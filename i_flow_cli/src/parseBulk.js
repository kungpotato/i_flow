const fs = require("fs");
const path = require("path");

// รองรับไฟล์ .txt (บรรทัดละ prompt), .json (array of object หรือ string), .csv (header row)
function parseBulkFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const raw = fs.readFileSync(filePath, "utf8");

  if (ext === ".json") {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) throw new Error("ไฟล์ JSON ต้องเป็น array");
    return data.map((row) => (typeof row === "string" ? { prompt: row } : row));
  }

  if (ext === ".csv") {
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return [];
    const header = splitCsvLine(lines[0]);
    return lines.slice(1).map((line) => {
      const cells = splitCsvLine(line);
      const row = {};
      header.forEach((key, i) => (row[key.trim()] = (cells[i] || "").trim()));
      if (row.imageCount) row.imageCount = Number(row.imageCount);
      if (row.videoCount) row.videoCount = Number(row.videoCount);
      return row;
    });
  }

  // default: .txt หรือไม่มีนามสกุล — หนึ่งบรรทัดต่อหนึ่ง prompt, ข้ามบรรทัดว่าง/comment (#)
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"))
    .map((prompt) => ({ prompt }));
}

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQuotes = !inQuotes;
    } else if (c === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out;
}

module.exports = { parseBulkFile };
