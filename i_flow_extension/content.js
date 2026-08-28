// content.js
// รันอยู่บนหน้า labs.google/fx/*/tools/flow
// ทำหน้าที่กรอก prompt, ตั้งค่า (อัตราส่วน/จำนวน/โมเดล), กดสร้าง, และรอผลลัพธ์

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// เช็คว่าอิลิเมนต์ "มองเห็นได้จริง" หรือไม่
//
// ห้ามใช้ `el.offsetParent !== null` เป็นตัวเช็คการมองเห็นเด็ดขาด! — ตาม spec ของเบราว์เซอร์
// offsetParent จะเป็น null เสมอถ้าอิลิเมนต์เป็น position:fixed แม้จะมองเห็นและคลิกได้ปกติทุกอย่าง
// (ยืนยันกับหน้า Flow จริงแล้ว: ปุ่ม "โปรเจ็กต์ใหม่" เป็นปุ่มลอย position:fixed ทำให้ offsetParent
// เป็น null ตลอด โค้ดเดิมจึงกรองปุ่มนี้ทิ้งทุกครั้ง 100% — เป็นสาเหตุจริงของบั๊ก "หา tile ไม่เจอ")
function isVisible(el) {
  if (!el) return false;
  if (typeof el.checkVisibility === "function") return el.checkVisibility();
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const cs = getComputedStyle(el);
  return cs.display !== "none" && cs.visibility !== "hidden" && cs.opacity !== "0";
}

// รอจนอิลิเมนต์ที่ตรงกับ selector (รองรับหลาย selector คั่นด้วย comma) โผล่ขึ้นมา
async function waitFor(selector, { timeout = 8000, root = document } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const el = root.querySelector(selector);
    if (el) return el;
    await sleep(150);
  }
  return null;
}

// หา element (button/[role=radio]/[role=tab]/[role=option]) ที่ข้อความหรือ aria-label ตรงกับ text
function findByText(text, { root = document, roles = ["button", '[role="radio"]', '[role="tab"]', '[role="option"]', '[role="menuitem"]'] } = {}) {
  const needle = text.trim().toLowerCase();
  const candidates = root.querySelectorAll(roles.join(","));
  for (const el of candidates) {
    const label = (el.getAttribute("aria-label") || el.textContent || "").trim().toLowerCase();
    if (label === needle || label.includes(needle)) return el;
  }
  return null;
}

// ยืนยันแล้วว่า synthetic el.click() ธรรมดาใช้ไม่ได้ผลแน่นอนกับแอพนี้ (บางครั้งทำงาน บางครั้งไม่)
// ต่างจากปุ่ม "สร้าง" ที่ใช้ CDP click แล้ว work 100% ทุกครั้งที่ทดสอบจริง — จึงเปลี่ยนมาใช้ CDP
// click (ผ่าน background.js) กับทุกจุดคลิกในหน้า Flow เพื่อความเสถียร ไม่ใช่แค่ปุ่มส่งอีกต่อไป
async function clickWhenReady(el) {
  if (!el) return false;
  // behavior:"instant" สำคัญ — ถ้าปล่อยให้ smooth-scroll ตำแหน่งที่อ่านได้จาก getBoundingClientRect
  // ด้านล่างอาจเป็นตำแหน่งระหว่างที่หน้ายังเลื่อนอยู่ ทำให้ CDP คลิกผิดจุด
  el.scrollIntoView({ block: "center", behavior: "instant" });
  await sleep(150);
  const rect = el.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const res = await chrome.runtime.sendMessage({ type: "cdp_click", x, y });
  return !!(res && res.ok);
}

// ยืนยันแล้วว่า Flow's prompt editor ปฏิเสธ synthetic input ทุกชนิด (การตั้ง .value/.innerText
// ตรงๆ, dispatchEvent, แม้แต่ document.execCommand) — ปุ่มส่งจะยังคง aria-disabled=true เสมอ
// content script เองไม่มีทาง dispatch trusted keyboard event ได้ (ข้อจำกัดความปลอดภัยของ Chrome)
// จึงต้องขอให้ background.js พิมพ์แทนผ่าน chrome.debugger (CDP Input.insertText) ซึ่งนับเป็น
// trusted input จริง — ต้อง focus() อิลิเมนต์ที่นี่ก่อน (การ focus ธรรมดาไม่ต้อง trusted)
//
// ห้ามแตะ .innerText/.textContent ของอิลิเมนต์นี้ตรงๆ โดยเด็ดขาด — ทดสอบแล้วว่าแค่ตั้ง
// .innerText = "" เพื่อ "ล้างค่า" เฉยๆ ก็ทำให้ editor เข้าสถานะพัง (internal state desync จาก DOM)
// จนไม่รับแม้แต่ trusted input ถัดไปอีกเลย — การล้างข้อความเดิม (ถ้ามี) ต้องทำผ่าน CDP Backspace
// (ดู cdpInsertText ใน background.js) เท่านั้น
async function setPromptText(selectors, text) {
  console.log("[i-flow] setPromptText start");
  const input = await waitFor(selectors.promptInput, { timeout: 10000 });
  console.log("[i-flow] setPromptText: input found?", !!input);
  if (!input) throw new Error("หา prompt input ไม่เจอ — กรุณา calibrate selector 'promptInput' ในหน้า Options");
  input.focus();
  await sleep(100);

  // เช็ค (อ่านอย่างเดียว ไม่แตะ DOM) ว่ามีข้อความเดิมค้างอยู่ไหม เพื่อบอกจำนวน backspace ที่ต้องส่ง
  // ให้ background.js — ถ้าว่างอยู่แล้ว (กรณีปกติ: หน้าเพิ่ง reload หรือ Flow ล้างกล่องเองหลังส่งสำเร็จ)
  // จะได้ไม่ต้องยิง backspace เข้าไปเปล่าๆ โดยไม่จำเป็น
  const existingLength = input.innerText.trim().length;
  console.log("[i-flow] setPromptText: existingLength=", existingLength, "sending cdp_insert_text...");

  const res = await chrome.runtime.sendMessage({ type: "cdp_insert_text", text, clearLength: existingLength });
  console.log("[i-flow] setPromptText: cdp_insert_text response=", JSON.stringify(res));
  if (!res || !res.ok) {
    throw new Error("พิมพ์ prompt ผ่าน CDP ไม่สำเร็จ: " + (res && res.error ? res.error : "unknown error"));
  }
}

// หา element ที่ textContent().trim() ตรงเป๊ะ (ไม่ใช่ substring) — ใช้กับปุ่ม material-icon
// ที่ไม่มี aria-label ให้พึ่ง เช่น "arrow_forwardสร้าง" ("สร้าง" อย่างเดียวจะชนกับปุ่มอื่นที่มีคำนี้ด้วย)
function findExactText(text, { root = document, tag = "button" } = {}) {
  const candidates = root.querySelectorAll(tag);
  for (const el of candidates) {
    if (isVisible(el) && el.textContent.trim() === text) return el;
  }
  return null;
}

// กล่องพิมพ์ prompt ของ Flow มี 2 โหมด: "Agent" (แชทกับผู้ช่วย AI — ปุ่มส่งจะไม่ enable ให้สร้างสื่อ
// ตรงๆ) กับโหมด "สร้างตรง" (แสดง chip โมเดล/อัตราส่วน/จำนวน เช่น "Nano Banana 2 x2" — ปุ่มส่ง
// enable จริง) ต้องสลับไปโหมด "สร้างตรง" ก่อนเสมอ ไม่งั้นกดส่งไปก็ไม่มีอะไรเกิดขึ้น (ปุ่มถูก disable)
function isDirectCreateMode() {
  return !!Array.from(document.querySelectorAll("button")).find(
    (b) => isVisible(b) && /x[1-4]$/.test(b.textContent.trim())
  );
}

// เปิดโปรเจกต์ใหม่ที่ว่างเปล่า — background.js จะ navigate มาที่หน้า dashboard (ไม่ใช่โปรเจกต์เดิม)
// ก่อนเรียก handleGenerate ทุกครั้งแล้ว ที่นี่แค่คลิก tile "โปรเจกต์ใหม่" แล้วรอให้เข้าโปรเจกต์จริง
// สำคัญมาก: ต้องทำแบบนี้ทุกครั้ง ไม่ reuse โปรเจกต์เดิม เพราะยืนยันจากการทดสอบจริงแล้วว่าถ้า reuse ซ้ำ
// ผลลัพธ์จากรอบก่อนหน้าที่ยัง render อยู่เบื้องหลัง (server-side) อาจมาปนกับผลลัพธ์ของ prompt ใหม่ได้
// (เจอเคสจริง: ได้ไฟล์วิดีโอของ prompt อื่นมาแทน ไม่ใช่แค่จำนวนผิด)
function findNewProjectTile() {
  return Array.from(document.querySelectorAll("button, div[role='button'], a")).find(
    (el) =>
      isVisible(el) &&
      (el.textContent.includes("โปรเจ็กต์ใหม่") || el.textContent.includes("โปรเจกต์ใหม่"))
  );
}

async function createNewProject() {
  if (location.href.includes("/project/")) {
    console.log("[i-flow] createNewProject: already inside a project, skip");
    return true;
  }
  // รอ dashboard render tile ขึ้นมา (แค่เจอ tile ที่มองเห็นได้จริงก็พอ)
  // หมายเหตุประวัติบั๊ก: ที่เคย timeout ทุกครั้งไม่ใช่เพราะ dashboard โหลดช้าหรือ carousel ขยับ
  // แต่เพราะตัวกรอง `offsetParent !== null` ตัดปุ่มนี้ทิ้ง 100% (ปุ่มเป็น position:fixed) — ดู isVisible()
  let tile = null;
  const readyStart = Date.now();
  while (Date.now() - readyStart < 15000) {
    tile = findNewProjectTile();
    if (tile) {
      const r = tile.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) break;
      tile = null;
    }
    await sleep(300);
  }
  console.log("[i-flow] createNewProject: tile found?", !!tile, "after", Date.now() - readyStart, "ms");
  if (!tile) return false;

  // คลิกแล้วรอ URL เปลี่ยนเป็น /project/ — เผื่อคลิกแรกไม่ติด (หน้ายัง hydrate ไม่เสร็จ) ให้ลองซ้ำได้
  for (let attempt = 1; attempt <= 3; attempt++) {
    const target = findNewProjectTile() || tile;
    await clickWhenReady(target);
    const start = Date.now();
    while (Date.now() - start < 8000) {
      if (location.href.includes("/project/")) {
        console.log(`[i-flow] createNewProject: entered project on attempt ${attempt} after ${Date.now() - start}ms`);
        return true;
      }
      await sleep(300);
    }
    console.log(`[i-flow] createNewProject: attempt ${attempt} did not navigate, retrying`);
  }
  console.log("[i-flow] createNewProject: FAILED after 3 click attempts");
  return false;
}

async function ensureDirectCreateMode(selectors) {
  console.log("[i-flow] ensureDirectCreateMode: currently direct?", isDirectCreateMode());
  if (isDirectCreateMode()) return;
  const toggle = findExactText(selectors.agentModeToggleExactText);
  console.log("[i-flow] ensureDirectCreateMode: agent toggle found?", !!toggle);
  if (!toggle) return; // หาไม่เจอ — ปล่อยให้ลองต่อ เผื่อจริงๆ อยู่โหมดที่ใช้ได้อยู่แล้ว
  await clickWhenReady(toggle);
  await sleep(500);
  console.log("[i-flow] ensureDirectCreateMode: after toggle, direct?", isDirectCreateMode());
}

// รอจนหน้าเว็บ "นิ่งจริง" ก่อนเริ่มคลิกอะไรเลย — แทนที่จะเดา fixed delay (ซึ่งพิสูจน์แล้วว่าเดาไม่แม่น
// บางรอบ 4-6 วิก็ไม่พอ) ให้ poll เช็คว่า chip ตั้งค่ามีอยู่จริง + ขนาด/ตำแหน่งไม่ขยับแล้ว 2 รอบติดกัน
// (แปลว่า layout settle แล้ว ไม่ใช่แค่ element โผล่มาแต่ยังอยู่ระหว่าง animation/re-render)
async function waitForPageInteractive({ timeout = 20000 } = {}) {
  const start = Date.now();
  let lastRectKey = null;
  let stableCount = 0;
  while (Date.now() - start < timeout) {
    const chip = findDirectModeChip();
    if (chip) {
      const r = chip.getBoundingClientRect();
      const key = `${r.x.toFixed(1)},${r.y.toFixed(1)},${r.width.toFixed(1)},${r.height.toFixed(1)}`;
      if (r.width > 0 && r.height > 0) {
        if (key === lastRectKey) {
          stableCount++;
          if (stableCount >= 2) {
            console.log("[i-flow] waitForPageInteractive: stable after", Date.now() - start, "ms");
            return true;
          }
        } else {
          stableCount = 0;
        }
        lastRectKey = key;
      }
    }
    await sleep(300);
  }
  console.log("[i-flow] waitForPageInteractive: TIMEOUT after", timeout, "ms — proceeding anyway");
  return false;
}

// chip สรุปการตั้งค่าปัจจุบัน (เช่น "Nano Banana 2 x2" หรือ "วิดีโอ · 720p · 8s 16:9 x2") อยู่ในแถบเครื่องมือ
// ข้างกล่อง prompt เสมอตอนอยู่โหมด "สร้างตรง" — คลิกเพื่อเปิด popover ตั้งค่าจริง (คนละอันกับ
// "การตั้งค่า Agent" panel ที่งอกมาจากปุ่ม tune ซึ่งมีผลแค่กับโหมด Agent แชทเท่านั้น ไม่เกี่ยวกับโหมดนี้เลย)
// สังเกตว่า chip ตัวนี้ role !== "tab" ต่างจากปุ่ม count (x1-x4) ข้างในตัว popover เอง (role === "tab")
// ซึ่งข้อความลงท้ายด้วย x1-x4 เหมือนกัน จึงกรองด้วย role เพื่อไม่ให้ชนกัน
function findDirectModeChip() {
  return Array.from(document.querySelectorAll("button")).find(
    (b) => isVisible(b) && b.getAttribute("role") !== "tab" && /x[1-4]$/.test(b.textContent.trim())
  );
}

// popover ของ chip re-render ตัวเลือก (อัตราส่วน/ความละเอียด/ความยาว) ใหม่ทั้งหมดตามแท็บ
// รูปภาพ/วิดีโอที่เลือกอยู่ — ไม่มีปัญหาเรื่อง selector ชนกันข้ามประเภทเหมือน "การตั้งค่า Agent" panel
// เพราะ ณ เวลาใดเวลาหนึ่งจะเห็นแค่ตัวเลือกของประเภทที่เลือกอยู่ประเภทเดียว
async function applySettings(selectors, item) {
  console.log("[i-flow] applySettings start, item=", JSON.stringify(item));
  const chip = findDirectModeChip();
  console.log("[i-flow] applySettings: chip found?", !!chip, chip ? chip.textContent.trim() : null);
  if (!chip) return; // หา chip ไม่เจอ (เช่นยังไม่ได้อยู่โหมดสร้างตรง) — ปล่อยให้ ensureDirectCreateMode จัดการ

  // ยืนยันจาก log จริงแล้วว่าคลิก chip ครั้งแรกหลังแท็บเพิ่ง reload พลาด 100% แม้ retry 3 ครั้ง
  // (หน้ายัง hydrate ไม่เสร็จตอนคลิก) — เพิ่มจำนวนรอบ retry และเวลารอต่อรอบให้มากขึ้นชัดเจน
  let popoverOpened = false;
  for (let attempt = 0; attempt < 6 && !popoverOpened; attempt++) {
    await clickWhenReady(findDirectModeChip() || chip);
    await sleep(1000);
    popoverOpened = document.querySelectorAll('[role="tab"]').length > 0;
    console.log(`[i-flow] applySettings: chip click attempt ${attempt + 1}, popover opened?`, popoverOpened);
  }
  if (!popoverOpened) {
    console.log("[i-flow] applySettings: popover never opened after 3 tries, giving up on settings for this item");
    return;
  }

  const wantVideo = item.type === "video";
  const typeTab = Array.from(document.querySelectorAll('[role="tab"]')).find((t) =>
    t.textContent.trim().toLowerCase().includes(wantVideo ? "วิดีโอ" : "รูปภาพ")
  );
  console.log("[i-flow] applySettings: typeTab found?", !!typeTab, "wantVideo=", wantVideo);
  if (typeTab) {
    await clickWhenReady(typeTab);
    await sleep(400);
  }
  console.log(
    "[i-flow] applySettings: after type switch, sliders=",
    Array.from(document.querySelectorAll(selectors.tabSliderSelector)).map((t) => t.textContent.trim())
  );

  // popover re-render ตัวเลือกใหม่หลังสลับแท็บรูปภาพ/วิดีโอ (มี transition/delay ไม่แน่นอน) —
  // ถ้า query ทันทีอาจยังเจอปุ่มของแท็บเก่า หรือยังไม่มีปุ่มเลย ต้อง poll รอจนกว่าจะเจอค่าที่ต้องการ
  // จริงๆ แทนที่จะ sleep คงที่ตัวเดียวแล้วเดาว่าน่าจะ render เสร็จแล้ว (คือสาเหตุที่ videoCount เพี้ยน)
  async function clickMatchingSlider(value, { timeout = 2000 } = {}) {
    if (!value) return;
    const needle = String(value).toLowerCase();
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const el = Array.from(document.querySelectorAll(selectors.tabSliderSelector)).find((t) =>
        t.textContent.trim().toLowerCase().endsWith(needle)
      );
      if (el) {
        console.log("[i-flow] clickMatchingSlider: clicking", JSON.stringify(needle), "->", el.textContent.trim());
        await clickWhenReady(el);
        return;
      }
      await sleep(150);
    }
    console.log("[i-flow] clickMatchingSlider: TIMEOUT, never found", JSON.stringify(needle));
  }

  if (wantVideo) {
    // เรียงตามลำดับที่ปรากฏใน popover จริง: อัตราส่วน → ความละเอียด → ความยาว → จำนวน
    // ความยาวรับได้ทั้ง "10" และ "10s" (normalize ให้ลงท้าย s เสมอ เพราะปุ่มจริงคือ 4s/6s/8s/10s)
    await clickMatchingSlider(item.videoRatio);
    await clickMatchingSlider(item.videoResolution);
    await clickMatchingSlider(
      item.videoDuration ? `${String(item.videoDuration).replace(/s$/i, "")}s` : null
    );
    await clickMatchingSlider(item.videoCount ? `x${item.videoCount}` : null);
  } else {
    await clickMatchingSlider(item.imageRatio);
    await clickMatchingSlider(item.imageCount ? `x${item.imageCount}` : null);
  }

  const modelName = wantVideo ? item.videoModel : item.imageModel;
  if (modelName) {
    const modelBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent.includes(selectors.modelDropdownMarker)
    );
    if (modelBtn) {
      await clickWhenReady(modelBtn);
      await sleep(300);
      const option = findByText(modelName, { roles: [selectors.modelOptionList] });
      if (option) {
        await clickWhenReady(option);
      } else {
        // หาโมเดลที่ชื่อตรงกันไม่เจอ (เช่นพิมพ์ผิด หรือ Google เปลี่ยนชื่อโมเดล) — ต้องปิด dropdown เอง
        // ไม่งั้นมันจะค้างเปิดอยู่ แล้วไปรบกวนการตั้งค่า/คลิกขั้นตอนถัดไปแบบเงียบๆ (เจอปัญหานี้มาแล้วจริง)
        document.body.click();
        await sleep(200);
      }
    }
  }

  // ปิด popover ด้วยการคลิกที่อื่น (นอก popover) — ไม่มีปุ่ม "บันทึก" แบบ panel เดิม เพราะตั้งค่า
  // มีผลทันทีที่คลิกแต่ละตัวเลือกอยู่แล้ว
  document.body.click();
  await sleep(300);
  const chipAfter = findDirectModeChip();
  console.log("[i-flow] applySettings done, chip now reads:", chipAfter ? chipAfter.textContent.trim() : "(not found)");
}

async function waitForAll(selector, { count = 1, timeout = 4000, root = document } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const els = Array.from(root.querySelectorAll(selector));
    if (els.length >= count) return els;
    await sleep(150);
  }
  return Array.from(root.querySelectorAll(selector));
}

// รอจนปุ่มส่งเปลี่ยนจาก aria-disabled="true" เป็น "false" — Flow enable ปุ่มนี้แบบ async
// หลังรับ trusted input เข้าไปแล้วเท่านั้น (ไม่ใช่ทันทีที่พิมพ์เสร็จเป๊ะๆ)
async function waitForGenerateButtonEnabled(selectors, { timeout = 5000 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const btn = findExactText(selectors.generateButtonExactText);
    if (btn && btn.getAttribute("aria-disabled") === "false") return btn;
    await sleep(150);
  }
  return findExactText(selectors.generateButtonExactText);
}

async function clickGenerateAndConfirm(selectors) {
  const genBtn = await waitForGenerateButtonEnabled(selectors);
  if (!genBtn) throw new Error("หาปุ่ม Generate ไม่เจอ — กรุณา calibrate selector 'generateButton'");
  if (genBtn.getAttribute("aria-disabled") === "true") {
    throw new Error(
      "ปุ่มสร้างยัง disabled อยู่ — Flow ยังไม่รับ prompt ที่พิมพ์เข้าไป (อาจอยู่ผิดโหมด หรือ CDP insertText ไม่สำเร็จ)"
    );
  }

  const ok = await clickWhenReady(genBtn); // clickWhenReady ใช้ CDP click จริงอยู่แล้ว (ดูคอมเมนต์บนฟังก์ชัน)
  if (!ok) {
    throw new Error("คลิกปุ่มสร้างผ่าน CDP ไม่สำเร็จ");
  }

  // ถ้ามี dialog ยืนยันโผล่มา (โหมด confirm ทุกครั้ง) ให้กดยืนยัน
  const confirmBtn = await waitFor(selectors.confirmDialogButton, { timeout: 2500 });
  if (confirmBtn) await clickWhenReady(confirmBtn);
}

async function waitForResult(selectors, type, expectedCount, { timeout = 180000 } = {}) {
  // สำคัญ: มองแค่ tag ของประเภทที่ขอ (video หรือ image เท่านั้น) — ถ้าใช้ selector รวมทั้งสอง tag
  // จะเจอปัญหาสองอย่าง: (1) รูปเก่าจากโปรเจกต์เดิมที่ reuse ซ้ำถูกนับเป็นผลลัพธ์ปนไปด้วย
  // (2) poster thumbnail ของวิดีโอ (เป็น <img>) ถูกนับรวมกับตัววิดีโอเอง ทำให้ media count เพี้ยน
  //
  // สังเกตจากการทดสอบจริง: บางครั้งได้ media เกินจำนวนที่ขอ (เช่นขอ 1 ได้ 4-5) — คาดว่าเป็นผลจาก
  // งาน generate รอบก่อนหน้าที่ timeout/error ไปแล้วฝั่ง CLI แต่ Flow ยังสร้างต่ออยู่เบื้องหลัง (server-side)
  // แล้วมาโผล่เป็น "new" ในรอบถัดไปที่ diff กับ baseline — จึงต้อง "ตัด" ผลลัพธ์ที่จำนวนที่ขอจริง แล้วคืนค่า
  // ทันทีที่ครบจำนวน ไม่รอ poll ต่อ เพื่อลดโอกาสไปเก็บของเก่าที่เพิ่งมาเสร็จทีหลังปนเข้ามา
  const mediaSelector = selectors.resultMediaSelectorByType[type === "video" ? "video" : "image"];
  const cap = expectedCount && expectedCount > 0 ? expectedCount : Infinity;
  const start = Date.now();
  const seenBefore = new Set(Array.from(document.querySelectorAll(mediaSelector)).map((m) => m.src));
  while (Date.now() - start < timeout) {
    await sleep(1500);
    // [role="alert"] มักเป็น live region ที่มีอยู่ตลอดเวลาแม้ไม่มี error จริง (ว่างเปล่า) —
    // ต้องเช็คว่ามีข้อความจริงก่อน ไม่งั้นจะ false-positive ว่า error ทันทีทุกครั้ง
    // และต้องกันข้อความที่เท่ากับ document.title ด้วย (route announcer ของ SPA ประกาศชื่อหน้า
    // ผ่าน live region — ไม่ใช่ error) นอกจาก selector จะ exclude ตัว Next.js ไว้แล้วอีกชั้นหนึ่ง
    const errorEl = document.querySelector(selectors.resultCardError);
    if (errorEl) {
      const errText = errorEl.textContent.trim();
      if (errText.length > 0 && errText !== document.title.trim()) {
        return { ok: false, message: errText.slice(0, 300) };
      }
    }
    const current = Array.from(document.querySelectorAll(mediaSelector));
    const newMedia = current.filter((m) => m.src && !seenBefore.has(m.src));
    if (newMedia.length > 0) {
      const media = newMedia.slice(0, cap).map((m) => m.src);
      console.log(
        `[i-flow] waitForResult: found ${newMedia.length} new media, expected ${expectedCount}, returning ${media.length}`
      );
      return { ok: true, media };
    }
  }
  return { ok: false, message: "หมดเวลารอผลลัพธ์ (timeout) — ตรวจสอบหน้า Flow ด้วยตา หรือปรับ resultMediaSelectorByType" };
}

const EXT_BY_MIME = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

function slugify(text, maxLen = 40) {
  return (text || "media")
    .toLowerCase()
    .replace(/[^a-z0-9ก-๙\s-]/gi, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, maxLen) || "media";
}

async function fetchAsDataUrl(url) {
  const res = await fetch(url);
  const blob = await res.blob();
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
  return { dataUrl, type: blob.type };
}

function renderFilename(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, key) => (key in vars ? vars[key] : `{${key}}`));
}

async function downloadMedia(item, mediaUrls, itemIndex) {
  const downloadDir = item.downloadDir || "iflow";
  const template = item.filenameTemplate || "{prompt}-{index}-{n}-{timestamp}";
  const saved = [];
  for (let n = 0; n < mediaUrls.length; n++) {
    try {
      const { dataUrl, type } = await fetchAsDataUrl(mediaUrls[n]);
      const ext = EXT_BY_MIME[type] || (item.type === "video" ? "mp4" : "png");
      const baseName = renderFilename(template, {
        prompt: slugify(item.prompt),
        index: itemIndex + 1,
        n: n + 1,
        timestamp: Date.now(),
      });
      const filename = `${downloadDir}/${baseName}.${ext}`.replace(/\/+/g, "/");
      const res = await chrome.runtime.sendMessage({ type: "download_media", dataUrl, filename });
      saved.push(res && res.ok ? res.filename : null);
    } catch (e) {
      saved.push(null);
    }
  }
  return saved;
}

async function handleGenerate(item, settings, itemIndex) {
  console.log("[i-flow] handleGenerate START", JSON.stringify(item));
  const selectors = await getSelectors();
  try {
    // item.useNewProject มาจาก CLI flag `--project new|current` (default: new)
    //  - new     = เปิดโปรเจกต์ใหม่ที่ว่างเปล่าทุกครั้ง (ปลอดภัยกว่า ผลลัพธ์ไม่ปนกับรอบก่อน)
    //  - current = ทำในโปรเจกต์ที่เปิดอยู่ (เร็วกว่า แต่เสี่ยงผลลัพธ์เก่าปน ถ้ารอบก่อนยัง render ค้าง)
    // ถ้าสั่ง new แล้วเปิดไม่สำเร็จให้ error ไปเลย ไม่ fallback เงียบๆ ไปใช้โปรเจกต์เดิม เพราะผู้ใช้
    // เลือก new มาเพื่อความถูกต้องของผลลัพธ์ การแอบใช้โปรเจกต์เดิมแทนคือการให้ผลที่เชื่อถือไม่ได้
    if (item.useNewProject !== false) {
      const gotNewProject = await createNewProject();
      console.log("[i-flow] handleGenerate: createNewProject result", gotNewProject);
      if (!gotNewProject) {
        throw new Error(
          "เปิดโปรเจกต์ใหม่ไม่สำเร็จ (หา/คลิกปุ่ม 'โปรเจ็กต์ใหม่' ไม่ได้) — " +
            "ถ้าต้องการให้สร้างในโปรเจกต์ที่เปิดอยู่แทน ให้ใช้ --project current"
        );
      }
    } else {
      console.log("[i-flow] handleGenerate: --project current → ใช้โปรเจกต์ที่เปิดอยู่ ไม่เปิดใหม่");
    }
    // รอให้หน้า "นิ่งจริง" ก่อนแตะอะไรเลย — แทนที่จะพึ่ง fixed delay จาก background.js เพียงอย่างเดียว
    // (ซึ่งพิสูจน์แล้วจาก log จริงว่าเดาเวลาไม่แม่น บางรอบช้ากว่าที่คาดมาก)
    await waitForPageInteractive();
    // ต้องสลับไปโหมด "สร้างตรง" ก่อนเสมอ — applySettings ใช้ chip ที่มีเฉพาะโหมดนี้เท่านั้น
    await ensureDirectCreateMode(selectors);
    console.log("[i-flow] handleGenerate: ensureDirectCreateMode done");
    await applySettings(selectors, item);
    console.log("[i-flow] handleGenerate: applySettings done");
    await setPromptText(selectors, item.prompt);
    console.log("[i-flow] handleGenerate: setPromptText done");
    await sleep(300);
    await clickGenerateAndConfirm(selectors);
    console.log("[i-flow] handleGenerate: clickGenerateAndConfirm done, waiting for result...");
    const expectedCount = item.type === "video" ? item.videoCount : item.imageCount;
    const result = await waitForResult(selectors, item.type, expectedCount, { timeout: item.timeoutMs || 180000 });
    console.log("[i-flow] handleGenerate: waitForResult done", JSON.stringify(result));
    if (result.ok && result.media && result.media.length > 0) {
      result.savedFiles = await downloadMedia(item, result.media, itemIndex || 0);
    }
    return result;
  } catch (e) {
    console.log("[i-flow] handleGenerate: ERROR", e && e.message);
    return { ok: false, message: String(e && e.message ? e.message : e) };
  }
}

// --- โหมด Picker: ให้ผู้ใช้คลิกอิลิเมนต์จริงบนหน้า Flow เพื่อบันทึก selector ---
let pickerActive = false;
function startPicker(target) {
  if (pickerActive) return;
  pickerActive = true;
  const overlay = document.createElement("div");
  overlay.textContent = `i-flow: คลิกอิลิเมนต์สำหรับ "${target}" (กด Esc เพื่อยกเลิก)`;
  Object.assign(overlay.style, {
    position: "fixed", top: "8px", left: "8px", zIndex: 2147483647,
    background: "#111", color: "#fff", padding: "8px 12px", borderRadius: "6px",
    font: "13px sans-serif", boxShadow: "0 2px 8px rgba(0,0,0,.4)",
    // ห้ามให้ overlay ดักคลิกเอง ไม่งั้นถ้ามันบังอิลิเมนต์จริงพอดี (เช่นอยู่มุมซ้ายบนเหมือนกัน)
    // จะได้ selector ของ overlay ตัวเอง แทนที่จะเป็นอิลิเมนต์จริงบนหน้า Flow
    pointerEvents: "none",
  });
  document.body.appendChild(overlay);

  // ลอง selector ที่จำเพาะเจาะจงจาก attribute ที่มักคงที่ (id/data-testid/aria-label/placeholder/name)
  // ก่อนจะยอมใช้ nth-of-type ตามตำแหน่ง เพราะ selector ตามตำแหน่งเปราะบางมากถ้า DOM เปลี่ยนแม้เล็กน้อย
  function attrSelector(node) {
    const tag = node.tagName.toLowerCase();
    if (node.id) return `#${node.id}`;
    for (const attr of ["data-testid", "aria-label", "placeholder", "name"]) {
      const v = node.getAttribute(attr);
      if (v) return `${tag}[${attr}="${v.replace(/"/g, '\\"')}"]`;
    }
    return null;
  }

  function cssPath(el) {
    const direct = attrSelector(el);
    if (direct) return direct;

    // ไม่มี attribute จำเพาะบนตัว element เอง — ไล่ขึ้นไปหา ancestor ที่มี attribute จำเพาะเพื่อ anchor
    // แทนที่จะไล่ nth-of-type ขึ้นไปเรื่อยๆ แบบไม่มีจุดยึดเลย
    const parts = [];
    let node = el;
    while (node && node.nodeType === 1 && parts.length < 5) {
      const anchor = attrSelector(node);
      if (anchor) {
        parts.unshift(anchor);
        break;
      }
      let part = node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter((c) => c.tagName === node.tagName);
        if (siblings.length > 1) part += `:nth-of-type(${siblings.indexOf(node) + 1})`;
      }
      parts.unshift(part);
      node = parent;
    }
    return parts.join(" > ");
  }

  function onClick(e) {
    e.preventDefault();
    e.stopPropagation();
    const selector = cssPath(e.target);
    cleanup();
    chrome.runtime.sendMessage({ type: "picker_result", target, selector });
  }

  function onKey(e) {
    if (e.key === "Escape") cleanup();
  }

  function cleanup() {
    pickerActive = false;
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey, true);
    overlay.remove();
  }

  document.addEventListener("click", onClick, true);
  document.addEventListener("keydown", onKey, true);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "generate") {
    handleGenerate(message.item, message.settings || {}, message.index || 0).then(sendResponse);
    return true; // async response
  }
  if (message.type === "start_picker") {
    startPicker(message.target);
    sendResponse({ ok: true });
    return false;
  }
  return false;
});
