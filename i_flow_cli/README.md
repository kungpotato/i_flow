# i-flow CLI

CLI สำหรับสั่งสร้างวิดีโอ/รูปภาพผ่าน [Google Flow](https://labs.google/fx/th/tools/flow)
โดยควบคุมผ่าน [i-Flow Bridge extension](../i_flow_extension) ทั้งแบบทีละงาน (single) และแบบคิว (bulk)

## ติดตั้ง

```bash
cd i_flow_cli
npm install
npm link   # ทำให้เรียกคำสั่ง `i_flow` ได้จากทุกที่ (หรือใช้ node bin/i_flow.js แทนก็ได้)
```

ต้องติดตั้งและเปิด [i_flow_extension](../i_flow_extension) ไว้ใน Chrome และ **login เข้า Flow ไว้ล่วงหน้า**
CLI จะไม่ทำงานถ้าไม่มี extension เชื่อมต่อกลับมา

## คำสั่งหลัก

### สร้างสื่อรายการเดียว

```bash
i_flow generate -p "แมวส้มวิ่งเล่นบนสนามหญ้า สไตล์ cinematic" \
  --type video --video-ratio 16:9 --video-count 1 --video-duration 10 \
  --video-resolution 720p --video-model "Omni 1.1 Flash" \
  --confirm never --project new \
  --download-dir "i_flow/cats" --filename "{prompt}-{n}"
```

> ทดสอบจริงแล้วว่า `--video-duration 10` ได้ไฟล์ยาว 10 วินาทีจริง (ตรวจด้วย `ffprobe`)

### สร้างสื่อแบบ bulk จากไฟล์

รองรับ `.txt` (บรรทัดละ prompt), `.csv` (มี header), หรือ `.json` (array ของ string หรือ object)

คอลัมน์/คีย์ที่ใส่ได้ใน CSV/JSON: `prompt`, `type`, `imageRatio`, `imageCount`, `imageModel`,
`videoRatio`, `videoCount`, `videoDuration`, `videoResolution`, `videoModel`, `project`,
`downloadDir`, `filenameTemplate`, `timeoutMs`

**ค่าในแต่ละแถวจะชนะ flag ที่ใส่ตอนสั่ง** — ทำให้กำหนดต่างกันรายคลิปได้ เช่น

```csv
prompt,videoDuration,videoRatio
"แมวเดินเล่นในสวนตอนเช้า",4,16:9
"เหยี่ยวบินเหนือหุบเขา",10,16:9
```

```bash
i_flow bulk -f prompts.txt --type video --confirm never --download-dir "i_flow/batch1"
```

### ตั้งค่าเริ่มต้น (จะถูกใช้เมื่อไม่ระบุ option)

```bash
i_flow config list
i_flow config set imageModel "Nano Banana 2"
i_flow config set videoModel "Omni 1.1 Flash"
i_flow config set confirm never
i_flow config reset
```

### Calibrate selector ของหน้า Flow (ครั้งแรกก่อนใช้งานจริง)

```bash
i_flow calibrate promptInput
i_flow calibrate generateButton
```
แล้วไปคลิกอิลิเมนต์จริงบนแท็บ Flow ตามที่ overlay บอก (ดูรายละเอียดใน [i_flow_extension/README.md](../i_flow_extension/README.md))

## ตัวเลือกครบชุด (ตรงกับหน้าตั้งค่าของ Flow)

| Option | คำอธิบาย |
|---|---|
| `--type <image\|video>` | ประเภทสื่อ |
| `--image-ratio <16:9\|4:3\|1:1\|3:4\|9:16>` | อัตราส่วนภาพ |
| `--image-count <1-4>` | จำนวนภาพต่อครั้ง |
| `--image-model <name>` | โมเดลสร้างภาพ เช่น `Nano Banana 2` |
| `--video-ratio <16:9\|9:16>` | อัตราส่วนวิดีโอ |
| `--video-count <1-4>` | จำนวนวิดีโอต่อครั้ง |
| `--video-duration <4\|6\|8\|10>` | ความยาววิดีโอ (วินาที) — ค่าเริ่มต้น `8` |
| `--video-resolution <360p\|720p>` | ความละเอียดวิดีโอ — ค่าเริ่มต้น `720p` |
| `--video-model <name>` | โมเดลสร้างวิดีโอ เช่น `Omni 1.1 Flash` |
| `--confirm <always\|never>` | ยืนยันก่อนสร้างสื่อทุกครั้ง หรือสร้าง+ใช้เครดิตอัตโนมัติ |
| `--project <new\|current>` | `new` (ค่าเริ่มต้น) = เปิดโปรเจกต์ใหม่ทุกครั้ง ผลลัพธ์ไม่ปนกับรอบก่อน / `current` = สร้างในโปรเจกต์ที่เปิดอยู่ (เร็วกว่า แต่เสี่ยงผลปน) |
| `--download-dir <dir>` | โฟลเดอร์ปลายทางของไฟล์ที่ดาวน์โหลด |
| `--filename <template>` | รูปแบบชื่อไฟล์: `{prompt}` `{index}` `{n}` `{timestamp}` |
| `--out <dir>` | โฟลเดอร์บันทึก log สรุปผล (JSON) |
| `--timeout <ms>` | เวลารอผลลัพธ์ต่อรายการ |
| `--port <port>` | พอร์ตของ WebSocket bridge (default 8765) |

## เรื่องการดาวน์โหลดไฟล์

ไฟล์วิดีโอ/รูปภาพที่สร้างเสร็จจะถูกดาวน์โหลด "อัตโนมัติ" ผ่าน `chrome.downloads` API ของ extension
(CLI เองไม่มีสิทธิ์เข้าถึงไฟล์ในเบราว์เซอร์โดยตรง) ซึ่งมีข้อจำกัดสำคัญของ Chrome:

- **`--download-dir` เป็น path สัมพัทธ์กับโฟลเดอร์ Downloads เริ่มต้นของ Chrome เท่านั้น**
  เช่น `--download-dir "i_flow/cats"` ไฟล์จะไปอยู่ที่ `~/Downloads/i_flow/cats/...`
  (Chrome ไม่อนุญาตให้ extension เขียนไฟล์นอกโฟลเดอร์ Downloads หรือใช้ absolute path ได้)
- `--filename` เป็น template ของชื่อไฟล์ (ไม่รวมนามสกุล — นามสกุลจะถูกเติมให้อัตโนมัติตามชนิดไฟล์จริง)
- ผลสรุปการรัน (prompt, สถานะ, ลิงก์ media, ชื่อไฟล์ที่บันทึก) จะถูกเขียนเป็น JSON ไว้ที่ `--out` (default `~/i_flow-output/run-<timestamp>.json`) ด้วยเสมอ ไว้ตรวจสอบย้อนหลัง

## การทำงานภายใน

`i_flow generate` / `i_flow bulk` จะเปิด WebSocket server (`ws://127.0.0.1:<port>`) รอ extension เชื่อมต่อเข้ามา
ส่งงานไปให้ extension สั่งงานหน้า Flow จริง แล้ว stream สถานะความคืบหน้ากลับมาที่ terminal จนกว่าจะเสร็จ
ดูโค้ดได้ที่ [src/bridge.js](src/bridge.js) และฝั่ง extension ที่ [../i_flow_extension/background.js](../i_flow_extension/background.js)

ถ้ามีอีก process ถือ bridge/พอร์ตนี้อยู่แล้ว (เช่นสั่งซ้อนกันหลายคำสั่ง หรือมี [i_flow_mcp](../i_flow_mcp) เรียกอยู่พร้อมกัน)
คำสั่งใหม่จะ join เข้าไปเป็น client ของ bridge เดิมโดยอัตโนมัติแทนที่จะ error พอร์ตชนกัน — ใช้ extension connection เดียวกัน

ไฟล์ [test/mock-extension.js](test/mock-extension.js) ใช้จำลอง extension สำหรับทดสอบ CLI โดยไม่ต้องเปิด Chrome จริง
