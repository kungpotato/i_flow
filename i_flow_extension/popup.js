async function refresh() {
  const dot = document.getElementById("dot");
  const text = document.getElementById("statusText");
  const connectBtn = document.getElementById("connectBtn");
  const disconnectBtn = document.getElementById("disconnectBtn");
  const guide = document.getElementById("guide");

  try {
    const res = await chrome.runtime.sendMessage({ type: "get_status" });
    if (res && res.connected) {
      dot.className = "dot ok";
      text.textContent = "เชื่อมต่อ i-flow CLI แล้ว";
      guide.classList.remove("show");
    } else if (res && res.cliLikelyNotRunning) {
      dot.className = "dot bad";
      text.textContent = "หา i-flow CLI ไม่เจอ";
      guide.classList.add("show");
    } else if (res && res.enabled) {
      dot.className = "dot warn";
      text.textContent = "กำลังเชื่อมต่อ...";
      guide.classList.remove("show");
    } else {
      dot.className = "dot bad";
      text.textContent = "ยังไม่ได้เชื่อมต่อ — กด Connect เพื่อเริ่ม";
      guide.classList.remove("show");
    }
    connectBtn.disabled = !!(res && res.enabled);
    disconnectBtn.disabled = !(res && res.enabled);
  } catch (e) {
    dot.className = "dot bad";
    text.textContent = "ยังไม่เชื่อมต่อ";
  }
}

document.getElementById("connectBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "connect_bridge" });
  refresh();
});

document.getElementById("disconnectBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "disconnect_bridge" });
  refresh();
});

document.getElementById("openOptions").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

document.getElementById("copyBtn").addEventListener("click", async () => {
  const cmd = document.getElementById("cmdText").textContent;
  try {
    await navigator.clipboard.writeText(cmd);
    const msg = document.getElementById("copiedMsg");
    msg.textContent = "คัดลอกแล้ว ✓";
    setTimeout(() => (msg.textContent = ""), 1500);
  } catch (e) {
    // clipboard อาจถูกบล็อกในบาง context — ให้ผู้ใช้เลือกคัดลอกเองแทน
  }
});

refresh();
setInterval(refresh, 2000);
