const path = require("path");
const fs = require("fs");
const { Command } = require("commander");
const { loadConfig, saveConfig, setValue, CONFIG_FILE, DEFAULTS } = require("./config");
const { Bridge } = require("./bridge");
const { parseBulkFile } = require("./parseBulk");
const { buildItem, buildSettings } = require("./buildItem");

function addCommonGenOptions(cmd) {
  return cmd
    .option("-t, --type <image|video>", "ประเภทสื่อ")
    .option("--image-ratio <ratio>", "อัตราส่วนภาพ เช่น 16:9,4:3,1:1,3:4,9:16")
    .option("--image-count <n>", "จำนวนภาพ x1-x4")
    .option("--image-model <name>", "โมเดลสร้างภาพ เช่น 'Nano Banana 2'")
    .option("--video-ratio <ratio>", "อัตราส่วนวิดีโอ 16:9 หรือ 9:16")
    .option("--video-count <n>", "จำนวนวิดีโอ x1-x4")
    .option("--video-model <name>", "โมเดลสร้างวิดีโอ เช่น 'Omni 1.1 Flash'")
    .option("--video-duration <4|6|8|10>", "ความยาววิดีโอ (วินาที)")
    .option("--video-resolution <360p|720p>", "ความละเอียดวิดีโอ")
    .option("--confirm <always|never>", "ยืนยันก่อนสร้าง: always หรือ never")
    .option(
      "--project <new|current>",
      "สร้างในโปรเจกต์ใหม่ทุกครั้ง (new, ค่าเริ่มต้น — ผลลัพธ์ไม่ปนกับรอบก่อน) หรือใช้โปรเจกต์ที่เปิดอยู่ (current)"
    )
    .option("--port <port>", "พอร์ตของ WebSocket bridge", (v) => Number(v))
    .option("--timeout <ms>", "timeout ต่อรายการ (ms)", (v) => Number(v))
    .option("--out <dir>", "โฟลเดอร์บันทึกผลลัพธ์ (log/summary JSON)")
    .option(
      "--download-dir <dir>",
      "โฟลเดอร์ปลายทางของไฟล์วิดีโอ/รูปภาพที่ดาวน์โหลด (สัมพัทธ์กับโฟลเดอร์ Downloads ของ Chrome เท่านั้น — ข้อจำกัดของเบราว์เซอร์)"
    )
    .option(
      "--filename <template>",
      "รูปแบบชื่อไฟล์ รองรับ {prompt} {index} {n} {timestamp} เช่น '{prompt}-{n}'"
    );
}

function printEvent(msg) {
  const ts = new Date().toLocaleTimeString();
  if (msg.type === "job_status") {
    if (msg.state === "started") console.log(`[${ts}] เริ่มงาน — ทั้งหมด ${msg.total} รายการ`);
    if (msg.state === "done") console.log(`[${ts}] งานเสร็จสมบูรณ์`);
    if (msg.state === "error") console.log(`[${ts}] งานล้มเหลว: ${msg.message}`);
  } else if (msg.type === "item_status") {
    const n = msg.index + 1;
    if (msg.state === "start") console.log(`[${ts}] (${n}) เริ่ม: ${truncate(msg.prompt)}`);
    if (msg.state === "done") {
      console.log(`[${ts}] (${n}) เสร็จ ✓ media: ${(msg.media || []).length} ไฟล์`);
      (msg.savedFiles || []).forEach((f) => {
        if (f) console.log(`         ↳ บันทึกไว้ที่ (โฟลเดอร์ Downloads ของ Chrome) ${f}`);
        else console.log(`         ↳ ดาวน์โหลดไฟล์ล้มเหลว 1 รายการ`);
      });
    }
    if (msg.state === "error") console.log(`[${ts}] (${n}) ผิดพลาด ✗ ${msg.message}`);
  }
}

function truncate(s, n = 60) {
  if (!s) return "";
  return s.length > n ? s.slice(0, n) + "…" : s;
}

async function runJobAndReport(items, cliOpts, cfg, outDirOverride) {
  const bridge = new Bridge(cliOpts.port || cfg.port);
  await bridge.start();
  console.log(`เปิด bridge server ที่ ws://127.0.0.1:${cliOpts.port || cfg.port}`);
  console.log("กำลังรอ i-Flow Bridge extension เชื่อมต่อ (เปิด Chrome + แท็บ Flow ทิ้งไว้)...");

  const settings = buildSettings(cfg, cliOpts);
  try {
    const results = await bridge.runJob(items, settings, printEvent);
    const outDir = outDirOverride || cliOpts.out || cfg.outDir;
    fs.mkdirSync(outDir, { recursive: true });
    const outFile = path.join(outDir, `run-${Date.now()}.json`);
    fs.writeFileSync(outFile, JSON.stringify({ items, results }, null, 2));
    console.log(`บันทึกสรุปผลลัพธ์ไว้ที่ ${outFile}`);
    const failed = results.filter((r) => r && r.state === "error").length;
    if (failed > 0) {
      console.log(`มี ${failed}/${results.length} รายการล้มเหลว ดูรายละเอียดใน log ด้านบน`);
      process.exitCode = 1;
    }
  } catch (e) {
    console.error(`งานล้มเหลว: ${e.message}`);
    process.exitCode = 1;
  } finally {
    await bridge.stop();
  }
}

function buildProgram() {
  const program = new Command();
  program.name("i_flow").description("CLI สั่งสร้างวิดีโอ/รูปภาพผ่าน Google Flow (labs.google/fx/tools/flow)").version("0.1.0");

  addCommonGenOptions(
    program
      .command("generate")
      .description("สร้างสื่อรายการเดียว (single)")
      .requiredOption("-p, --prompt <text>", "prompt สำหรับสร้างสื่อ")
  ).action(async (opts) => {
    const cfg = loadConfig();
    const item = buildItem(cfg, opts, { prompt: opts.prompt });
    await runJobAndReport([item], opts, cfg);
  });

  addCommonGenOptions(
    program
      .command("bulk")
      .description("สร้างสื่อหลายรายการจากไฟล์ (.txt / .csv / .json)")
      .requiredOption("-f, --file <path>", "ไฟล์รายการ prompt")
  ).action(async (opts) => {
    const cfg = loadConfig();
    const rows = parseBulkFile(opts.file);
    if (rows.length === 0) {
      console.error("ไม่พบรายการ prompt ในไฟล์");
      process.exit(1);
    }
    const items = rows.map((row) => buildItem(cfg, opts, row));
    console.log(`โหลด ${items.length} รายการจาก ${opts.file}`);
    await runJobAndReport(items, opts, cfg);
  });

  const configCmd = program.command("config").description("ดู/แก้ไขค่าเริ่มต้นของ i-flow CLI");
  configCmd
    .command("list")
    .description("แสดงค่าปัจจุบันทั้งหมด")
    .action(() => {
      console.log(`ไฟล์ config: ${CONFIG_FILE}`);
      console.log(JSON.stringify(loadConfig(), null, 2));
    });
  configCmd
    .command("set <key> <value>")
    .description(`แก้ไขค่า (key ที่รองรับ: ${Object.keys(DEFAULTS).join(", ")})`)
    .action((key, value) => {
      const cfg = setValue(key, value);
      console.log(`ตั้งค่า ${key} = ${cfg[key]}`);
    });
  configCmd
    .command("reset")
    .description("รีเซ็ตค่าทั้งหมดกลับเป็นค่าเริ่มต้น")
    .action(() => {
      saveConfig({ ...DEFAULTS });
      console.log("รีเซ็ต config แล้ว");
    });

  program
    .command("bridge")
    .description("เปิด WebSocket bridge server ค้างไว้ (สำหรับ debug การเชื่อมต่อ extension)")
    .option("--port <port>", "พอร์ต", (v) => Number(v))
    .action(async (opts) => {
      const cfg = loadConfig();
      const bridge = new Bridge(opts.port || cfg.port);
      await bridge.start();
      console.log(`bridge server ที่ ws://127.0.0.1:${opts.port || cfg.port} — กำลังรอ extension เชื่อมต่อ (Ctrl+C เพื่อออก)`);
      await bridge.waitForExtension(60000).catch((e) => console.log(e.message));
      console.log("extension เชื่อมต่อแล้ว ✓");
    });

  program
    .command("calibrate <target>")
    .description(
      "สั่งให้ extension เข้าโหมดเลือกอิลิเมนต์สำหรับ selector ที่ระบุ (เช่น promptInput, generateButton)"
    )
    .option("--port <port>", "พอร์ต", (v) => Number(v))
    .action(async (target, opts) => {
      const cfg = loadConfig();
      const bridge = new Bridge(opts.port || cfg.port);
      await bridge.start();
      try {
        await bridge.waitForExtension();
        await bridge.calibrate(target);
        console.log(`ส่งคำสั่ง calibrate '${target}' แล้ว — ไปที่แท็บ Flow แล้วคลิกอิลิเมนต์ที่ต้องการ`);
      } catch (e) {
        console.error(`calibrate ล้มเหลว: ${e.message}`);
        process.exitCode = 1;
      } finally {
        await bridge.stop();
      }
    });

  return program;
}

module.exports = { buildProgram };
