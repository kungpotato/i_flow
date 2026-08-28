const DEFAULTS = {
  confirm: "always",
  imageRatio: "16:9",
  imageCount: "2",
  imageModel: "Nano Banana 2",
  videoRatio: "16:9",
  videoCount: "1",
  videoModel: "Omni 1.1 Flash",
};

async function load() {
  const { generationDefaults, selectorOverrides } = await chrome.storage.local.get([
    "generationDefaults",
    "selectorOverrides",
  ]);
  const cfg = { ...DEFAULTS, ...(generationDefaults || {}) };
  document.querySelector(`input[name=confirm][value="${cfg.confirm}"]`).checked = true;
  document.getElementById("imageRatio").value = cfg.imageRatio;
  document.getElementById("imageCount").value = cfg.imageCount;
  document.getElementById("imageModel").value = cfg.imageModel;
  document.getElementById("videoRatio").value = cfg.videoRatio;
  document.getElementById("videoCount").value = cfg.videoCount;
  document.getElementById("videoModel").value = cfg.videoModel;

  document.getElementById("overrides").textContent = JSON.stringify(selectorOverrides || {}, null, 2);
}

document.getElementById("save").addEventListener("click", async () => {
  const cfg = {
    confirm: document.querySelector("input[name=confirm]:checked").value,
    imageRatio: document.getElementById("imageRatio").value,
    imageCount: document.getElementById("imageCount").value,
    imageModel: document.getElementById("imageModel").value,
    videoRatio: document.getElementById("videoRatio").value,
    videoCount: document.getElementById("videoCount").value,
    videoModel: document.getElementById("videoModel").value,
  };
  await chrome.storage.local.set({ generationDefaults: cfg });
  const status = document.getElementById("saveStatus");
  status.textContent = "บันทึกแล้ว ✓";
  setTimeout(() => (status.textContent = ""), 2000);
});

document.getElementById("startPicker").addEventListener("click", async () => {
  const target = document.getElementById("pickerTarget").value;
  document.getElementById("pickerStatus").textContent = "สลับไปที่แท็บ Flow แล้วคลิกอิลิเมนต์...";
  const tabs = await chrome.tabs.query({ url: "https://labs.google/fx/*" });
  if (tabs.length === 0) {
    document.getElementById("pickerStatus").textContent = "ไม่พบแท็บ Flow ที่เปิดอยู่ — เปิดหน้า labs.google/fx/th/tools/flow ก่อน";
    return;
  }
  await chrome.tabs.update(tabs[0].id, { active: true });
  await chrome.tabs.sendMessage(tabs[0].id, { type: "start_picker", target });
});

// การบันทึกจริงทำที่ background.js (รันอยู่เสมอไม่ว่าหน้านี้จะเปิดอยู่หรือไม่) — ที่นี่แค่รีเฟรชการแสดงผล
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "picker_result") {
    document.getElementById("pickerStatus").textContent = `บันทึก ${message.target} = ${message.selector}`;
    setTimeout(async () => {
      const { selectorOverrides } = await chrome.storage.local.get("selectorOverrides");
      document.getElementById("overrides").textContent = JSON.stringify(selectorOverrides || {}, null, 2);
    }, 150);
  }
});

document.getElementById("resetOverrides").addEventListener("click", async () => {
  await chrome.storage.local.remove("selectorOverrides");
  document.getElementById("overrides").textContent = "{}";
});

load();
