# i-flow MCP Server

ห่อ [i_flow_cli](../i_flow_cli) ให้เป็น [MCP](https://modelcontextprotocol.io) server (stdio)
เพื่อให้ agent ใดๆ ที่คุย MCP protocol ได้ — Claude (Code/Desktop) หรือ Hermes agent — เรียกใช้เป็น tool ได้โดยตรง
โดยไม่ต้อง shell out ไปที่ `iflow` command

ตรรกะการสั่งงาน Flow (bridge, config, parse ไฟล์ bulk, build item) ใช้ร่วมกับ CLI ตัวเดียวกันทั้งหมด
(`require("../i_flow_cli/src/...")`) จึงไม่มีโค้ดซ้ำซ้อนสองชุด

## Tools ที่มีให้

| Tool | คำอธิบาย |
|---|---|
| `i_flow_generate` | สร้างวิดีโอ/รูปภาพ 1 รายการจาก prompt |
| `i_flow_bulk` | สร้างหลายรายการจากไฟล์ `.txt` / `.csv` / `.json` |
| `i_flow_config_get` | ดูค่าเริ่มต้นปัจจุบัน |
| `i_flow_config_set` | แก้ค่าเริ่มต้น |
| `i_flow_calibrate` | สั่ง extension เข้าโหมดเลือกอิลิเมนต์เพื่อ calibrate selector |

พารามิเตอร์ตรงกับ option ของ CLI ทุกตัว (ดู [../i_flow_cli/README.md](../i_flow_cli/README.md))

**สิ่งที่ยังต้องมีเสมอไม่ว่าจะเรียกผ่าน MCP หรือ CLI:** เปิด Chrome, โหลด `i_flow_extension`, login เข้า Flow,
และกด **Connect** ใน popup ของ extension เอง — server นี้ไม่ได้ทำ 3 ขั้นตอนนั้นแทนให้ (ดู [../i_flow_extension/README.md](../i_flow_extension/README.md))

### ทำงานพร้อมกับ CLI ได้เลย ไม่ต้องรอ/ไม่ชนกัน

ถ้ามี `iflow bridge` (หรือ `iflow generate`/`bulk` อื่น) กำลังถือ connection กับ extension อยู่แล้ว
เวลาเรียก tool ผ่าน MCP จะ **join เข้าไปเป็น client ของ bridge เดิมโดยอัตโนมัติ** แทนที่จะพยายาม bind พอร์ตซ้ำแล้ว error —
ใช้ extension connection เดียวกัน ไม่ต้องปิด CLI ก่อนเรียก MCP หรือกลับกัน ถ้าไม่มี CLI ไหนถือ bridge อยู่เลย
MCP server ก็จะเปิด bridge เองแบบเดียวกับที่ CLI ทำ (ดูรายละเอียด mechanism ที่ [../i_flow_cli/src/bridge.js](../i_flow_cli/src/bridge.js))

## ติดตั้ง

```bash
cd i_flow_mcp
npm install
```

## ใช้กับ Claude Code

โปรเจกต์นี้มีไฟล์ [.mcp.json](../.mcp.json) ที่ root อยู่แล้ว — Claude Code จะเห็น server `i-flow` เอง
เมื่อเปิดโปรเจกต์นี้ (อาจต้องกด allow ครั้งแรก) ไม่ต้องตั้งค่าเพิ่ม

## ใช้กับ Claude Desktop

เพิ่มใน `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "i-flow": {
      "command": "node",
      "args": ["/absolute/path/to/i_flow/i_flow_mcp/bin/server.js"]
    }
  }
}
```

ต้องใช้ absolute path (Claude Desktop ไม่ resolve relative path ให้) แล้ว restart Claude Desktop

## ใช้กับ Hermes agent (หรือ MCP client อื่นๆ)

Hermes agent (หรือ agent framework ใดๆ ที่รองรับ MCP tool-calling ผ่าน stdio) ต้องการแค่ command เดียวกัน
— เพิ่ม server นี้ในไฟล์ config ของ MCP client ฝั่งนั้นด้วยรูปแบบเดียวกับด้านบน:

```json
{
  "command": "node",
  "args": ["/absolute/path/to/i_flow/i_flow_mcp/bin/server.js"]
}
```

ถ้า framework ของคุณรองรับ "add MCP server จาก command" ผ่าน CLI ของมันเอง ก็ใช้คำสั่งเดียวกันได้เลย เช่น

```bash
node /absolute/path/to/i_flow/i_flow_mcp/bin/server.js
```

server คุยผ่าน stdio ตาม MCP spec มาตรฐาน ไม่มีอะไรเฉพาะเจาะจงกับ Claude — client ตัวไหนก็ต่อได้ตราบใดที่รองรับ
`tools/list` และ `tools/call`

## ทดสอบเอง (ไม่ต้องเปิด Claude/Hermes)

```bash
node test/smoke.js
```

สคริปต์นี้ต่อ MCP client แบบ in-memory เข้ากับ server, list tools, และเรียก `i_flow_config_get` / `i_flow_config_set`
เพื่อยืนยันว่า server บูตและตอบ tool call ได้ถูกต้อง (ไม่ได้ทดสอบการสั่งงาน Flow จริง เพราะต้องมี extension + browser)
