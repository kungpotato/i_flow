const fs = require("fs");
const path = require("path");
const os = require("os");

const CONFIG_DIR = path.join(os.homedir(), ".iflow");
const CONFIG_FILE = path.join(CONFIG_DIR, "config.json");

const DEFAULTS = {
  port: 8765,
  confirm: "always", // "always" | "never"
  type: "video", // "image" | "video"
  imageRatio: "16:9",
  imageCount: 2,
  imageModel: "Nano Banana 2",
  videoRatio: "16:9",
  videoCount: 1,
  videoModel: "Omni Flash",
  timeoutMs: 180000,
  outDir: path.join(os.homedir(), "iflow-output"),
  // path นี้สัมพัทธ์กับโฟลเดอร์ Downloads ของ Chrome เสมอ (ข้อจำกัดของ chrome.downloads API)
  downloadDir: "iflow",
  filenameTemplate: "{prompt}-{index}-{n}-{timestamp}",
};

function ensureDir() {
  if (!fs.existsSync(CONFIG_DIR)) fs.mkdirSync(CONFIG_DIR, { recursive: true });
}

function loadConfig() {
  ensureDir();
  if (!fs.existsSync(CONFIG_FILE)) return { ...DEFAULTS };
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
    return { ...DEFAULTS, ...raw };
  } catch (e) {
    return { ...DEFAULTS };
  }
}

function saveConfig(cfg) {
  ensureDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
}

function setValue(key, value) {
  const cfg = loadConfig();
  if (!(key in DEFAULTS)) throw new Error(`ไม่รู้จัก config key: ${key}`);
  let v = value;
  if (["port", "imageCount", "videoCount", "timeoutMs"].includes(key)) v = Number(value);
  cfg[key] = v;
  saveConfig(cfg);
  return cfg;
}

module.exports = { CONFIG_DIR, CONFIG_FILE, DEFAULTS, loadConfig, saveConfig, setValue };
