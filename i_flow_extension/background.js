// background.js (service worker)
// ต่อ WebSocket เข้าไปหา i-flow CLI (ซึ่งเปิด WS server ไว้ที่ localhost)
// แล้วส่งต่อคำสั่งไปให้ content script บนแท็บ Flow ทำงาน จากนั้นส่งผลลัพธ์กลับ CLI

const WS_URL = "ws://127.0.0.1:8765";
const FLOW_URL_MATCH = "https://labs.google/fx/";

let ws = null;
let reconnectTimer = null;
let flowTabId = null;
// ผู้ใช้ต้องกด "Connect" ใน popup เองเท่านั้น ห้าม auto-connect ตอนติดตั้ง/เปิดเบราว์เซอร์
// ค่านี้ถูก persist ไว้ใน storage เพื่อให้คงสถานะ "เปิดใช้งานอยู่" ต่อได้แม้ service worker
// จะถูก Chrome สั่งพักแล้วปลุกใหม่ (ไม่ใช่การ auto-connect รอบใหม่ แต่เป็นการรักษาสถานะเดิม)
let bridgeEnabled = false;
// ใช้บอก popup ว่า "หา CLI ไม่เจอ" จริงๆ (ผ่านไปสักพักแล้วยัง refuse อยู่)
// ไม่ใช่แค่ยังเชื่อมต่อ ครั้งแรกไม่สำเร็จทันที
let retryCount = 0;
let lastCloseCode = null;

// --- CDP (chrome.debugger) — สำหรับพิมพ์ข้อความ/คลิกแบบ "trusted" จริงๆ ---
// ยืนยันแล้วว่า Flow's prompt editor ปฏิเสธ synthetic event ทุกชนิด (execCommand, dispatchEvent
// แบบ JS ธรรมดา) — ปุ่มส่งจะยังคง aria-disabled=true แม้ข้อความจะแสดงในกล่องแล้วก็ตาม
// ต้องใช้ chrome.debugger (Chrome DevTools Protocol) ยิง Input.insertText ซึ่งเป็น trusted input
// จริงๆ เทียบเท่าการพิมพ์เอง — Chrome จะโชว์แถบแจ้งเตือน "extension is debugging this browser"
// ระหว่างที่ debugger attach อยู่ (หลีกเลี่ยงไม่ได้ เป็นกลไกความปลอดภัยของ Chrome เอง)
const debuggedTabs = new Set();

async function ensureDebuggerAttached(tabId) {
  if (debuggedTabs.has(tabId)) {
    console.log("[i-flow:bg][cdp] already attached to tab", tabId);
    return;
  }
  console.log("[i-flow:bg][cdp] attaching debugger to tab", tabId);
  await new Promise((resolve, reject) => {
    chrome.debugger.attach({ tabId }, "1.3", () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  });
  debuggedTabs.add(tabId);
  console.log("[i-flow:bg][cdp] attached OK");
  chrome.debugger.onDetach.addListener((source) => {
    if (source.tabId === tabId) debuggedTabs.delete(tabId);
  });
}

function sendDebuggerCommand(tabId, method, params) {
  return new Promise((resolve, reject) => {
    chrome.debugger.sendCommand({ tabId }, method, params, (result) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(result);
    });
  });
}

// ส่ง keydown+keyup แบบ trusted จริงผ่าน CDP — ใช้ล้างข้อความเดิมด้วย Backspace ซ้ำๆ
// (ห้ามแตะ .innerText/.textContent ตรงๆ เด็ดขาด — ทดสอบแล้วว่าทำให้ editor เข้าสถานะพัง จน
// ไม่รับแม้แต่ trusted input ถัดไปอีกเลย เพราะ internal state ของ editor desync จาก DOM จริง)
async function cdpBackspace(tabId) {
  await sendDebuggerCommand(tabId, "Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Backspace",
    code: "Backspace",
    windowsVirtualKeyCode: 8,
  });
  await sendDebuggerCommand(tabId, "Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Backspace",
    code: "Backspace",
    windowsVirtualKeyCode: 8,
  });
}

// พิมพ์ข้อความ "จริง" ลงในอิลิเมนต์ที่ focus อยู่ (เรียก el.focus() ที่ content script ก่อนหน้านี้แล้ว)
// clearLength = จำนวนตัวอักษรที่ต้องลบก่อน (content script วัดจาก innerText.length มาให้ — อ่านอย่างเดียว
// ไม่ได้แตะ DOM) ถ้าเป็น 0 (กล่องว่างอยู่แล้ว ซึ่งเป็นกรณีปกติ) จะไม่ยิง backspace เข้าไปเปล่าๆ เลย
async function cdpInsertText(tabId, text, clearLength = 0) {
  console.log("[i-flow:bg][cdp] cdpInsertText start, clearLength=", clearLength, "text=", JSON.stringify(text));
  await ensureDebuggerAttached(tabId);
  for (let i = 0; i < clearLength; i++) await cdpBackspace(tabId);
  console.log("[i-flow:bg][cdp] backspaces done, sending Input.insertText");
  const res = await sendDebuggerCommand(tabId, "Input.insertText", { text });
  console.log("[i-flow:bg][cdp] Input.insertText result:", JSON.stringify(res));
}

// คลิกแบบ trusted จริงที่พิกัด x,y (viewport coordinates)
async function cdpClick(tabId, x, y) {
  console.log("[i-flow:bg][cdp] cdpClick at", x, y);
  await ensureDebuggerAttached(tabId);
  // ส่ง mousemove ไปที่จุดนั้นก่อน (เหมือน hover ก่อนคลิกจริง) บาง component ต้องการ pointerover/move
  // ก่อนถึงจะ handle mousedown ถูกต้อง — และใส่ buttons:1 (bitmask ปุ่มซ้าย) ตาม spec ของ CDP
  await sendDebuggerCommand(tabId, "Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons: 0 });
  await sendDebuggerCommand(tabId, "Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await sleep(80); // เผื่อ dwell time ระหว่างกดกับปล่อย เหมือนคลิกจริงของมนุษย์
  await sendDebuggerCommand(tabId, "Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x,
    y,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
}

async function detachDebugger(tabId) {
  if (!debuggedTabs.has(tabId)) return;
  await new Promise((resolve) => chrome.debugger.detach({ tabId }, () => resolve()));
  debuggedTabs.delete(tabId);
}

function log(...args) {
  console.log("[i-flow:bg]", ...args);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function loadEnabledState() {
  const { bridgeEnabled: stored } = await chrome.storage.local.get("bridgeEnabled");
  bridgeEnabled = !!stored;
  if (bridgeEnabled) connect();
}

function connect() {
  if (!bridgeEnabled) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  ws = new WebSocket(WS_URL);

  ws.onopen = () => {
    log("connected to CLI bridge");
    retryCount = 0;
    lastCloseCode = null;
    send({ type: "hello", role: "extension", version: "0.1.0" });
  };

  ws.onmessage = async (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch (e) {
      log("bad message", event.data);
      return;
    }
    handleCliMessage(msg);
  };

  ws.onclose = (event) => {
    lastCloseCode = event.code;
    if (bridgeEnabled) {
      retryCount++;
      log("disconnected, retrying in 2s");
      scheduleReconnect();
    }
  };

  ws.onerror = (err) => {
    log("ws error", err);
  };
}

function disconnect() {
  bridgeEnabled = false;
  retryCount = 0;
  lastCloseCode = null;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws) {
    ws.onclose = null; // กัน onclose สั่ง reconnect ซ้ำ
    ws.close();
    ws = null;
  }
}

async function setEnabled(enabled) {
  bridgeEnabled = enabled;
  await chrome.storage.local.set({ bridgeEnabled: enabled });
  if (enabled) connect();
  else disconnect();
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, 2000);
}

function send(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function ensureFlowTab() {
  if (flowTabId !== null) {
    try {
      const tab = await chrome.tabs.get(flowTabId);
      if (tab && tab.url && tab.url.startsWith(FLOW_URL_MATCH)) return flowTabId;
    } catch (e) {
      flowTabId = null;
    }
  }
  const existing = await chrome.tabs.query({ url: FLOW_URL_MATCH + "*" });
  if (existing.length > 0) {
    flowTabId = existing[0].id;
    await chrome.tabs.update(flowTabId, { active: true });
    return flowTabId;
  }
  const created = await chrome.tabs.create({ url: "https://labs.google/fx/th/tools/flow", active: true });
  flowTabId = created.id;
  await waitForTabComplete(flowTabId);
  return flowTabId;
}

function waitForTabComplete(tabId) {
  return new Promise((resolve) => {
    function listener(id, info) {
      if (id === tabId && info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(listener);
        // ยืนยันด้วย log จริงว่า 1500ms ไม่พอ — คลิกแรกหลัง reload (เปิด popover ตั้งค่า) พลาด
        // ทุกครั้ง 100% แม้ retry 3 ครั้งในนั้น แสดงว่าแอพยัง hydrate ไม่เสร็จตอน "complete" + 1.5s
        setTimeout(resolve, 4000);
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
    setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, 20000);
  });
}

async function injectContentScript(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["selectors.js", "content.js"] });
}

// chrome.tabs.sendMessage ไม่มี timeout ในตัว — ถ้า content script ฝั่งรับไม่เคยเรียก sendResponse
// (เช่น มี listener ค้างซ้ำจาก extension reload ก่อนหน้า ที่ยัง handle ข้อความแต่ไม่ตอบ) มันจะค้าง
// รอตลอดไปแบบไม่มี error ใดๆ เลย — ต้องครอบ timeout เองเพื่อไม่ให้ค้างเงียบๆ
function withTimeout(promise, ms, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms)),
  ]);
}

async function sendToContent(tabId, message, timeoutMs = 15000) {
  const timeoutMessage =
    `ไม่ได้รับคำตอบจาก content script ภายใน ${Math.round(timeoutMs / 1000)} วิ — ` +
    "แท็บ Flow อาจมี content script ค้างจากการ reload extension ก่อนหน้า ลอง refresh แท็บ Flow (ไม่ใช่แค่ reload extension) แล้วลองใหม่";
  try {
    return await withTimeout(chrome.tabs.sendMessage(tabId, message), timeoutMs, timeoutMessage);
  } catch (e) {
    // แท็บ Flow อาจเปิดค้างไว้ตั้งแต่ก่อนติดตั้ง/reload extension ทำให้ content script
    // ไม่เคยถูก inject เข้าไป ("Could not establish connection. Receiving end does not exist.")
    // ลอง inject เองแล้วส่งซ้ำอีกครั้งก่อนจะยอมแพ้ — แต่ถ้า error คือ timeout ของเราเอง (content script
    // ตอบรับข้อความแต่ไม่เคยตอบกลับ) การ inject ซ้ำไม่ช่วยอะไร ให้โยน error เดิมออกไปเลย
    if (e && e.message === timeoutMessage) throw e;
    log("sendMessage failed, injecting content script and retrying:", e.message);
    await injectContentScript(tabId);
    await sleep(300);
    return withTimeout(chrome.tabs.sendMessage(tabId, message), timeoutMs, timeoutMessage);
  }
}

async function handleCliMessage(msg) {
  if (msg.type === "ping") {
    send({ type: "pong", id: msg.id });
    return;
  }

  if (msg.type === "job") {
    const items = msg.items || [];
    send({ type: "job_status", jobId: msg.jobId, state: "started", total: items.length });

    let tabId;
    try {
      tabId = await ensureFlowTab();
    } catch (e) {
      send({ type: "job_status", jobId: msg.jobId, state: "error", message: "ไม่สามารถเปิดแท็บ Flow ได้: " + e.message });
      return;
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      send({ type: "item_status", jobId: msg.jobId, index: i, state: "start", prompt: item.prompt });
      try {
        // ถ้า item ขอโปรเจกต์ใหม่ (default) ต้องพาไปที่หน้า dashboard ก่อน เพื่อให้ content script
        // กดปุ่ม "โปรเจ็กต์ใหม่" ได้ — โปรเจกต์ใหม่ที่ว่างเปล่าทำให้ผลลัพธ์ของรอบก่อนที่ยัง render
        // ค้างอยู่เบื้องหลัง (server-side) ไม่ปนเข้ามาในรอบนี้ (เจอเคสจริง: ได้วิดีโอผิด prompt มาเลย)
        //
        // และเปิดเป็น "แท็บใหม่" แทน navigate แท็บเดิมซ้ำๆ เพื่อเลี่ยง state/listener ที่สะสมในแท็บเดิม
        // (เห็น MaxListenersExceededWarning สะสมขึ้นทุกครั้งที่ reload ในแท็บที่ใช้ยาวๆ)
        //
        // ถ้าเป็น --project current: ไม่แตะแท็บเลย ใช้หน้าที่เปิดค้างไว้อยู่แล้วต่อได้ทันที
        if (item.useNewProject !== false) {
          console.log("[i-flow:bg] opening a fresh tab (dashboard) before item", i);
          try {
            await detachDebugger(tabId);
          } catch (e) {
            // ignore
          }
          try {
            await chrome.tabs.remove(tabId);
          } catch (e) {
            // ignore ถ้าแท็บถูกปิดไปแล้วด้วยเหตุผลอื่น
          }
          const created = await chrome.tabs.create({ url: "https://labs.google/fx/th/tools/flow", active: true });
          tabId = created.id;
          flowTabId = tabId;
          await waitForTabComplete(tabId);
        } else {
          console.log("[i-flow:bg] --project current → ใช้แท็บ/โปรเจกต์เดิม ไม่เปิดแท็บใหม่ (item", i, ")");
        }
        const result = await sendToContent(
          tabId,
          { type: "generate", item, settings: msg.settings || {}, index: i },
          (item.timeoutMs || 180000) + 30000 // เผื่อเวลาตั้งค่า/พิมพ์ prompt ก่อนเข้าสู่ waitForResult
        );
        send({
          type: "item_status",
          jobId: msg.jobId,
          index: i,
          state: result.ok ? "done" : "error",
          message: result.message,
          media: result.media || [],
          savedFiles: result.savedFiles || [],
        });
      } catch (e) {
        send({ type: "item_status", jobId: msg.jobId, index: i, state: "error", message: String(e && e.message ? e.message : e) });
      }
    }

    send({ type: "job_status", jobId: msg.jobId, state: "done" });
    if (tabId !== undefined) await detachDebugger(tabId);
    return;
  }

  if (msg.type === "calibrate") {
    const tabId = await ensureFlowTab();
    await sendToContent(tabId, { type: "start_picker", target: msg.target });
    return;
  }
}

// รับผลลัพธ์การ picker element จาก content script แล้วบันทึกเป็น selector override ทันที
// (ต้องบันทึกที่นี่ ไม่ใช่ที่ options.js เพราะ background.js รันอยู่เสมอ ไม่ว่าหน้า Options
// จะเปิดอยู่หรือไม่ก็ตาม — ถ้าสั่ง calibrate มาจาก `iflow calibrate` โดยไม่ได้เปิดหน้า Options
// options.js จะไม่ทำงานเลย ทำให้ override หายไปเงียบๆ ถ้าฝากให้ options.js เป็นคนบันทึกเพียงที่เดียว)
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "picker_result") {
    (async () => {
      const { selectorOverrides } = await chrome.storage.local.get("selectorOverrides");
      const next = { ...(selectorOverrides || {}), [message.target]: message.selector };
      await chrome.storage.local.set({ selectorOverrides: next });
      log(`บันทึก selector override: ${message.target} = ${message.selector}`);
    })();
    send({ type: "picker_result", target: message.target, selector: message.selector });
    return false;
  }
  if (message.type === "get_status") {
    sendResponse({
      enabled: bridgeEnabled,
      connected: !!ws && ws.readyState === WebSocket.OPEN,
      retryCount,
      cliLikelyNotRunning: bridgeEnabled && retryCount >= 1,
    });
    return false;
  }
  if (message.type === "connect_bridge") {
    setEnabled(true).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.type === "disconnect_bridge") {
    setEnabled(false).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.type === "cdp_insert_text") {
    const tabId = sender.tab && sender.tab.id;
    if (tabId === undefined) {
      sendResponse({ ok: false, error: "ไม่รู้ tabId ของผู้ส่ง" });
      return false;
    }
    cdpInsertText(tabId, message.text, message.clearLength || 0)
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (message.type === "cdp_click") {
    const tabId = sender.tab && sender.tab.id;
    if (tabId === undefined) {
      sendResponse({ ok: false, error: "ไม่รู้ tabId ของผู้ส่ง" });
      return false;
    }
    cdpClick(tabId, message.x, message.y)
      .then(() => sendResponse({ ok: true }))
      .catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }
  if (message.type === "download_media") {
    chrome.downloads.download(
      { url: message.dataUrl, filename: message.filename, conflictAction: "uniquify", saveAs: false },
      (downloadId) => {
        if (chrome.runtime.lastError || downloadId === undefined) {
          sendResponse({ ok: false, error: chrome.runtime.lastError && chrome.runtime.lastError.message });
        } else {
          sendResponse({ ok: true, downloadId, filename: message.filename });
        }
      }
    );
    return true; // async response
  }
  return false;
});

// ไม่ auto-connect ตอนติดตั้ง — โหลดสถานะที่ผู้ใช้ตั้งไว้ล่าสุดเท่านั้น
// (ถ้าผู้ใช้ยังไม่เคยกด Connect เลย ค่านี้จะเป็น false และจะไม่เชื่อมต่อจนกว่าจะกดปุ่มเอง)
loadEnabledState();
chrome.runtime.onStartup.addListener(loadEnabledState);
chrome.alarms.create("keepalive", { periodInMinutes: 0.4 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "keepalive" && bridgeEnabled) connect();
});
