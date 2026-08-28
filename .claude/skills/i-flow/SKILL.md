---
name: i-flow
description: สั่งสร้างวิดีโอ/รูปภาพผ่าน Google Flow (labs.google/fx/tools/flow) แบบ single หรือ bulk โดยควบคุมผ่าน i-flow CLI/MCP tool และ i-Flow Bridge Chrome extension. ใช้เมื่อผู้ใช้ขอให้ "สร้างวิดีโอ/รูปภาพด้วย Flow", "gen วิดีโอจาก prompt", "bulk generate", "สั่ง Google Flow", หรือพูดถึง i-flow/i_flow ตรงๆ
---

# i-flow — สั่งงาน Google Flow อัตโนมัติ

Skill นี้ใช้สั่งให้ [Google Flow](https://labs.google/fx/th/tools/flow) สร้างวิดีโอหรือรูปภาพจาก prompt
ผ่านสามส่วนที่ทำงานร่วมกัน:

1. **i_flow_extension** — Chrome extension ที่ควบคุมหน้า Flow จริง (ต้องติดตั้ง + login + กด Connect เอง)
2. **i_flow_cli** — คำสั่ง `iflow` / `i_flow` ที่เปิด WebSocket bridge แล้วสั่งงาน extension
3. **i_flow_mcp** — MCP server ที่ห่อ CLI เดิมให้เรียกเป็น tool ได้โดยตรง (ไม่ต้อง shell out)

## เมื่อไหร่ควรใช้ skill นี้

ผู้ใช้ขอให้สร้าง/gen วิดีโอหรือรูปภาพผ่าน Flow, ทำ bulk generation จาก list ของ prompt,
หรือถามเกี่ยวกับการตั้งค่า/แก้ปัญหาการเชื่อมต่อของ i-flow

## ก่อนเริ่มงานทุกครั้ง — เช็คก่อนว่าพร้อมหรือยัง

ต้องมีครบทั้ง 3 ข้อนี้ ไม่งั้นการสั่งงานจะ timeout:

1. เปิด Chrome, โหลด `i_flow_extension` แบบ unpacked ไว้แล้ว (`chrome://extensions`)
2. login เข้า `https://labs.google/fx/th/tools/flow` ไว้ในแท็บ Chrome เรียบร้อย
3. เปิด popup ของ extension แล้วกด **Connect** (extension ไม่ auto-connect เอง)

ถ้าไม่แน่ใจว่าผู้ใช้ทำครบหรือยัง ให้ถามหรือแจ้งขั้นตอนนี้ก่อนสั่งงานจริง — อย่าเดาว่าพร้อมแล้ว

## วิธีสั่งงาน

### ถ้ามี MCP tool ต่อ (แนะนำ — ไม่ต้อง shell out)

เรียก tool ตรงๆ:
- `i_flow_generate` — สร้างสื่อ 1 รายการ (ต้องมี `prompt`; ตัวเลือกอื่น optional: `type`, `imageRatio`, `imageCount`,
  `imageModel`, `videoRatio`, `videoCount`, `videoDuration` (4/6/8/10 วินาที), `videoResolution` (360p/720p),
  `videoModel`, `confirm`, `project` (new/current), `downloadDir`, `filename`, `timeoutMs`, `port`)
- `i_flow_bulk` — สร้างจากไฟล์ (`filePath` เป็น `.txt`/`.csv`/`.json`) + ตัวเลือกเดียวกับ generate
- `i_flow_config_get` / `i_flow_config_set` — ดู/แก้ค่าเริ่มต้น
- `i_flow_calibrate` — เข้าโหมดเลือกอิลิเมนต์บนหน้า Flow (ใช้ตอน setup ครั้งแรก หรือ selector เดิมพัง)

### ถ้าไม่มี MCP ต่อ ใช้ CLI ผ่าน shell แทน

```bash
i_flow generate -p "<prompt>" --type video --video-duration 10 --confirm never
i_flow bulk -f prompts.txt --type video --video-duration 8
i_flow config list
i_flow calibrate promptInput
```

ดูตัวเลือกทั้งหมดได้ที่ [../../i_flow_cli/README.md](../../i_flow_cli/README.md)

## ข้อควรระวัง

- `--download-dir` / `downloadDir` เป็น path สัมพัทธ์กับโฟลเดอร์ Downloads ของ Chrome เท่านั้น
  (ข้อจำกัดของ chrome.downloads API — ไม่สามารถใช้ absolute path หรือโฟลเดอร์นอก Downloads ได้)
- การสร้างสื่อใช้เครดิตบัญชี Google Labs ของผู้ใช้จริง — ก่อนสั่ง bulk จำนวนมาก ให้เตือนผู้ใช้เรื่องโควตา/เครดิตก่อน
- ถ้า selector ของหน้า Flow ใช้ไม่ได้ (error ว่าเจอ element ไม่ครบ) ให้แนะนำ `i_flow_calibrate` / `iflow calibrate <target>`
  แทนการเดา fix เอง เพราะต้องให้ผู้ใช้คลิกอิลิเมนต์จริงบนเบราว์เซอร์ของเขา
