# i-flow

สั่งให้ [Google Flow](https://labs.google/fx/th/tools/flow) สร้างวิดีโอ/รูปภาพจาก prompt แบบอัตโนมัติ
ทั้งทีละรายการ (single) และเป็นคิว (bulk) — สั่งได้ทั้งจาก terminal โดยตรง หรือให้ AI agent
(Claude, Hermes, หรือ agent อื่นที่คุย MCP ได้) สั่งงานแทนก็ได้

## โครงสร้างโปรเจกต์

| โฟลเดอร์ | คืออะไร |
|---|---|
| [i_flow_extension/](i_flow_extension) | Chrome extension ที่ควบคุมหน้า Flow จริง (กรอก prompt, ตั้งค่า, กดสร้าง, ดาวน์โหลดผลลัพธ์) |
| [i_flow_cli/](i_flow_cli) | CLI (`iflow` / `i_flow`) สั่งงานผ่าน terminal — เปิด WebSocket bridge คุยกับ extension |
| [i_flow_mcp/](i_flow_mcp) | MCP server ห่อ CLI เดิม ให้ agent เรียกเป็น tool ได้ตรงๆ (Claude Code/Desktop, Hermes, ฯลฯ) |
| [.claude/skills/i-flow/](.claude/skills/i-flow/SKILL.md) | Claude Skill — สอน Claude ว่าเมื่อไหร่/อย่างไรควรใช้ i-flow |

ทั้งสามส่วน (CLI, MCP) เรียกตรรกะชุดเดียวกันจาก `i_flow_cli/src` — ไม่มีโค้ดสั่งงาน Flow ซ้ำซ้อนกันหลายที่

## Setup ครั้งแรก

1. **ติดตั้ง extension**: เปิด `chrome://extensions` → Developer mode → Load unpacked → เลือกโฟลเดอร์ `i_flow_extension/`
2. **Login Flow**: เปิดแท็บ `https://labs.google/fx/th/tools/flow` แล้ว login ด้วยบัญชี Google ของคุณ ทิ้งแท็บนี้ไว้
3. **ติดตั้ง CLI**: `cd i_flow_cli && npm install && npm link`
4. **Calibrate selector** (ครั้งแรกเท่านั้น หรือเมื่อ UI ของ Flow เปลี่ยน): `iflow calibrate promptInput` แล้วคลิกอิลิเมนต์จริงตามที่บอก ทำซ้ำกับ target อื่นๆ (ดู [i_flow_extension/README.md](i_flow_extension/README.md))
5. **เชื่อมต่อ**: คลิกไอคอน extension → กด **Connect** (extension จะไม่เชื่อมต่อเองอัตโนมัติ ต้องกดทุกครั้งที่ต้องการใช้งาน)

## ใช้งาน

**ผ่าน terminal ตรงๆ:**
```bash
# คลิปเดียว
iflow generate -p "เหยี่ยวบินเหนือหุบเขา" --type video --video-duration 10 --confirm never

# หลายคลิปจากไฟล์ (bulk)
iflow bulk -f prompts.txt --type video --video-duration 8 --confirm never
```

**ผ่าน AI agent (Claude/Hermes):** ติดตั้ง [i_flow_mcp](i_flow_mcp) แล้วให้ agent เรียก tool `i_flow_generate` /
`i_flow_bulk` ได้เลย — ดูวิธีตั้งค่าในแต่ละ agent ที่ [i_flow_mcp/README.md](i_flow_mcp/README.md)
ถ้าใช้ Claude Code ให้เปิดโปรเจกต์นี้ตรงๆ จะเห็น MCP server (`.mcp.json`) และ skill (`.claude/skills/i-flow`) ให้อัตโนมัติ

รายละเอียด option ทั้งหมด (อัตราส่วน, จำนวน, โมเดล, ยืนยันก่อนสร้าง, โฟลเดอร์ดาวน์โหลด ฯลฯ) อยู่ที่
[i_flow_cli/README.md](i_flow_cli/README.md)

## ข้อจำกัดที่ควรรู้

- Selector ของหน้า Flow **ตรวจสอบกับหน้าจริงที่ login แล้ว** (ไม่ใช่การเดา) และผ่านการสร้างวิดีโอจริงสำเร็จ
  ถ้า Google เปลี่ยน UI จน selector ใช้ไม่ได้ ยังมีโหมด calibrate ให้ override ได้จากหน้า Options
- `--download-dir` เป็น path สัมพัทธ์กับโฟลเดอร์ Downloads ของ Chrome เท่านั้น (ข้อจำกัดของ `chrome.downloads` API)
- การสร้างสื่อใช้เครดิตบัญชี Google Labs ของคุณ — ทดสอบด้วยจำนวนน้อยๆ ก่อนรัน bulk ชุดใหญ่
- ระหว่างที่ extension ทำงาน Chrome จะโชว์แถบ "กำลัง debug เบราว์เซอร์นี้" — เลี่ยงไม่ได้ เพราะ Flow รับเฉพาะ
  trusted input จึงต้องใช้ `chrome.debugger` (ดูเหตุผลเต็มที่ [i_flow_extension/README.md](i_flow_extension/README.md))
- **ทดสอบจริงแล้วเฉพาะโหมด single** (`generate`) — `bulk` หลายรายการยังไม่ได้ทดสอบ end-to-end
