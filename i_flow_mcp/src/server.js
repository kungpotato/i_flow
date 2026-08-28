// i-flow-mcp: MCP server ที่ห่อ i-flow CLI ให้เรียกผ่าน MCP protocol ได้
// ใช้ได้กับ agent ใดๆ ที่พูด MCP (stdio) เช่น Claude Desktop/Code หรือ Hermes agent
//
// server นี้ "reuse" โค้ดจาก ../i_flow_cli ตรงๆ (bridge/config/buildItem/parseBulk)
// เพื่อไม่ให้ตรรกะการสั่งงาน Flow ซ้ำซ้อนกันสองที่ — ทั้ง CLI และ MCP เรียกโค้ดชุดเดียวกัน

const path = require("path");
const { z } = require("zod");
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");

const CLI_SRC = path.join(__dirname, "..", "..", "i_flow_cli", "src");
const { loadConfig, setValue, DEFAULTS, CONFIG_FILE } = require(path.join(CLI_SRC, "config"));
const { Bridge } = require(path.join(CLI_SRC, "bridge"));
const { parseBulkFile } = require(path.join(CLI_SRC, "parseBulk"));
const { buildItem, buildSettings } = require(path.join(CLI_SRC, "buildItem"));

const genOptionsShape = {
  type: z.enum(["image", "video"]).optional().describe("ประเภทสื่อ (ค่าเริ่มต้นจาก config)"),
  imageRatio: z.enum(["16:9", "4:3", "1:1", "3:4", "9:16"]).optional().describe("อัตราส่วนภาพ"),
  imageCount: z.number().int().min(1).max(4).optional().describe("จำนวนภาพ x1-x4"),
  imageModel: z.string().optional().describe("โมเดลสร้างภาพ เช่น 'Nano Banana 2'"),
  videoRatio: z.enum(["16:9", "9:16"]).optional().describe("อัตราส่วนวิดีโอ"),
  videoCount: z.number().int().min(1).max(4).optional().describe("จำนวนวิดีโอ x1-x4"),
  videoModel: z.string().optional().describe("โมเดลสร้างวิดีโอ เช่น 'Omni 1.1 Flash'"),
  videoDuration: z.union([z.literal(4), z.literal(6), z.literal(8), z.literal(10)]).optional().describe("ความยาววิดีโอ (วินาที)"),
  videoResolution: z.enum(["360p", "720p"]).optional().describe("ความละเอียดวิดีโอ"),
  confirm: z.enum(["always", "never"]).optional().describe("ยืนยันก่อนสร้างสื่อทุกครั้ง หรือสร้างอัตโนมัติ"),
  project: z
    .enum(["new", "current"])
    .optional()
    .describe("สร้างในโปรเจกต์ใหม่ทุกครั้ง (new, default) หรือใช้โปรเจกต์ที่เปิดอยู่ (current)"),
  downloadDir: z.string().optional().describe("โฟลเดอร์ปลายทาง (สัมพัทธ์กับ Downloads ของ Chrome เท่านั้น)"),
  filename: z.string().optional().describe("รูปแบบชื่อไฟล์ เช่น '{prompt}-{n}'"),
  timeoutMs: z.number().int().optional().describe("timeout ต่อรายการ (ms)"),
  port: z.number().int().optional().describe("พอร์ตของ WebSocket bridge (default 8765)"),
};

function resultsToText(items, results) {
  const lines = results.map((r, i) => {
    const p = items[i].prompt.slice(0, 60);
    if (!r) return `(${i + 1}) [ไม่มีผลลัพธ์] ${p}`;
    if (r.state === "error") return `(${i + 1}) ✗ ผิดพลาด: ${r.message} — "${p}"`;
    const files = (r.savedFiles || []).filter(Boolean);
    return `(${i + 1}) ✓ เสร็จ — "${p}"${files.length ? " → " + files.join(", ") : ""}`;
  });
  return lines.join("\n");
}

async function runItems(items, cliLikeOpts, cfg) {
  const bridge = new Bridge(cliLikeOpts.port || cfg.port);
  await bridge.start();
  try {
    await bridge.waitForExtension(15000);
    const settings = buildSettings(cfg, cliLikeOpts);
    const results = await bridge.runJob(items, settings);
    return results;
  } finally {
    await bridge.stop();
  }
}

function buildServer() {
  const server = new McpServer({ name: "i-flow-mcp", version: "0.1.0" });

  server.registerTool(
    "i_flow_generate",
    {
      title: "สร้างวิดีโอ/รูปภาพ 1 รายการ (Google Flow)",
      description:
        "สั่งให้ i-Flow Bridge extension กรอก prompt และสร้างวิดีโอหรือรูปภาพบน Google Flow (labs.google/fx/tools/flow) " +
        "รายการเดียว ต้องเปิด Chrome + extension + Connect + login Flow ไว้ก่อน (ดู i_flow_extension/README.md) " +
        "ไม่เช่นนั้นจะ timeout พร้อมคำแนะนำวิธีแก้",
      inputSchema: {
        prompt: z.string().describe("ข้อความ prompt สำหรับสร้างสื่อ"),
        ...genOptionsShape,
      },
    },
    async (args) => {
      const cfg = loadConfig();
      const item = buildItem(cfg, args, { prompt: args.prompt });
      try {
        const results = await runItems([item], args, cfg);
        return { content: [{ type: "text", text: resultsToText([item], results) }] };
      } catch (e) {
        return {
          content: [
            {
              type: "text",
              text:
                `เรียก i-flow ไม่สำเร็จ: ${e.message}\n\n` +
                "ตรวจสอบว่า: 1) เปิด Chrome และโหลด i_flow_extension แล้ว 2) กด Connect ใน popup ของ extension " +
                "3) login และเปิดแท็บ https://labs.google/fx/th/tools/flow ทิ้งไว้",
            },
          ],
          isError: true,
        };
      }
    }
  );

  server.registerTool(
    "i_flow_bulk",
    {
      title: "สร้างวิดีโอ/รูปภาพหลายรายการจากไฟล์ (bulk)",
      description:
        "อ่านไฟล์รายการ prompt (.txt บรรทัดละรายการ / .csv มี header / .json array) แล้วสั่งสร้างสื่อทีละรายการ " +
        "ตามคิว ต้องเปิด Chrome + extension + Connect + login Flow ไว้ก่อนเช่นเดียวกับ i_flow_generate",
      inputSchema: {
        filePath: z.string().describe("path ของไฟล์รายการ prompt (.txt/.csv/.json)"),
        ...genOptionsShape,
      },
    },
    async (args) => {
      const cfg = loadConfig();
      let rows;
      try {
        rows = parseBulkFile(args.filePath);
      } catch (e) {
        return { content: [{ type: "text", text: `อ่านไฟล์ไม่สำเร็จ: ${e.message}` }], isError: true };
      }
      if (rows.length === 0) {
        return { content: [{ type: "text", text: "ไม่พบรายการ prompt ในไฟล์" }], isError: true };
      }
      const items = rows.map((row) => buildItem(cfg, args, row));
      try {
        const results = await runItems(items, args, cfg);
        const failed = results.filter((r) => r && r.state === "error").length;
        const summary = `รวม ${items.length} รายการ, สำเร็จ ${items.length - failed}, ผิดพลาด ${failed}\n\n`;
        return { content: [{ type: "text", text: summary + resultsToText(items, results) }] };
      } catch (e) {
        return {
          content: [
            {
              type: "text",
              text:
                `เรียก i-flow bulk ไม่สำเร็จ: ${e.message}\n\n` +
                "ตรวจสอบว่าเปิด Chrome + extension + กด Connect + login Flow ไว้แล้วหรือยัง",
            },
          ],
          isError: true,
        };
      }
    }
  );

  server.registerTool(
    "i_flow_config_get",
    {
      title: "ดูค่าเริ่มต้นปัจจุบันของ i-flow",
      description: "แสดงค่า config เริ่มต้นทั้งหมด (อัตราส่วน/จำนวน/โมเดล/ยืนยันก่อนสร้าง/โฟลเดอร์ดาวน์โหลด ฯลฯ)",
      inputSchema: {},
    },
    async () => {
      const cfg = loadConfig();
      return { content: [{ type: "text", text: `ไฟล์: ${CONFIG_FILE}\n${JSON.stringify(cfg, null, 2)}` }] };
    }
  );

  server.registerTool(
    "i_flow_config_set",
    {
      title: "ตั้งค่าเริ่มต้นของ i-flow",
      description: `แก้ไขค่า config เริ่มต้นหนึ่งค่า (key ที่รองรับ: ${Object.keys(DEFAULTS).join(", ")})`,
      inputSchema: {
        key: z.string().describe("ชื่อ key เช่น videoModel, confirm, downloadDir"),
        value: z.string().describe("ค่าที่จะตั้ง"),
      },
    },
    async ({ key, value }) => {
      try {
        const cfg = setValue(key, value);
        return { content: [{ type: "text", text: `ตั้งค่า ${key} = ${cfg[key]}` }] };
      } catch (e) {
        return { content: [{ type: "text", text: e.message }], isError: true };
      }
    }
  );

  server.registerTool(
    "i_flow_calibrate",
    {
      title: "เข้าโหมดเลือกอิลิเมนต์เพื่อ calibrate selector ของหน้า Flow",
      description:
        "สั่งให้ extension เข้าโหมด picker บนแท็บ Flow เพื่อให้ผู้ใช้คลิกอิลิเมนต์จริงและบันทึก selector ทับ default " +
        "ใช้ครั้งแรกก่อนใช้งานจริง หรือเมื่อ selector เดิมใช้ไม่ได้แล้ว (เช่น promptInput, generateButton, resultCard)",
      inputSchema: {
        target: z
          .string()
          .describe(
            "ชื่อ selector target เช่น promptInput, generateButton, modeImageTab, modeVideoTab, imageModelDropdown, videoModelDropdown, confirmDialogButton, resultCard"
          ),
        port: z.number().int().optional(),
      },
    },
    async ({ target, port }) => {
      const cfg = loadConfig();
      const bridge = new Bridge(port || cfg.port);
      await bridge.start();
      try {
        await bridge.waitForExtension(15000);
        await bridge.calibrate(target);
        return {
          content: [
            { type: "text", text: `ส่งคำสั่ง calibrate '${target}' แล้ว — ไปคลิกอิลิเมนต์จริงบนแท็บ Flow ตอนนี้ได้เลย` },
          ],
        };
      } catch (e) {
        return { content: [{ type: "text", text: e.message }], isError: true };
      } finally {
        await bridge.stop();
      }
    }
  );

  return server;
}

async function main() {
  const server = buildServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

module.exports = { buildServer, main };
