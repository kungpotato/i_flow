# i-Flow Bridge (Chrome Extension)

เชื่อม [i-flow CLI](../i_flow_cli) เข้ากับหน้า Google Flow (`https://labs.google/fx/*/tools/flow`)
เพื่อสั่งกรอก prompt, ตั้งค่า, และกด "สร้าง" อัตโนมัติ ทั้งแบบทีละงาน (single) และแบบคิวหลายงาน (bulk)

## วิธีติดตั้ง

1. เปิด `chrome://extensions`
2. เปิด "Developer mode" (มุมขวาบน)
3. กด "Load unpacked" แล้วเลือกโฟลเดอร์นี้ (`i_flow_extension/`)
4. ล็อกอินบัญชี Google ของคุณที่ `https://labs.google/fx/th/tools/flow` ตามปกติในแท็บ Chrome (extension ไม่ได้จัดการ login ให้)

## สถานะ: ทดสอบกับหน้า Flow จริงจนสร้าง+ดาวน์โหลดวิดีโอสำเร็จครบ pipeline แล้ว (2026-08-28)

ค่า default ใน `selectors.js` ไม่ใช่การเดา — ผ่านการตรวจสอบและแก้ไขซ้ำหลายรอบกับหน้า Flow ที่ login จริง
จนสร้างวิดีโอจริงสำเร็จและดาวน์โหลดไฟล์ได้ครบทั้ง pipeline (CLI → extension → Flow → ไฟล์บนเครื่อง)
ถ้า Google เปลี่ยน UI ในอนาคตจน selector ใช้ไม่ได้ ยังมีโหมด "เลือกอิลิเมนต์" (calibrate) ให้ override
ได้จากหน้า Options ของ extension โดยไม่ต้องแก้โค้ด

**สิ่งสำคัญที่ค้นพบระหว่างตรวจสอบ (ทุกข้อยืนยันด้วยการทดสอบจริง ไม่ใช่การเดา):**
- กล่องพิมพ์ prompt ของ Flow มี 2 โหมด — "Agent" (แชทกับผู้ช่วย AI, ปุ่มส่งไม่ enable ให้สร้างสื่อโดยตรง)
  กับโหมด "สร้างตรง" (มี chip โมเดล/อัตราส่วน/จำนวนโชว์ เช่น "Nano Banana 2 x2") — extension จะสลับไปโหมด
  "สร้างตรง" ให้อัตโนมัติก่อนพิมพ์ prompt ทุกครั้ง
- การตั้งค่า (อัตราส่วน/ความละเอียด/ความยาว/จำนวน/โมเดล) ของโหมด "สร้างตรง" อยู่ใน popover ที่เปิดจาก
  chip สรุปค่านั้นเอง — **ไม่ใช่** "การตั้งค่า Agent" panel (เปิดจากปุ่ม tune) ซึ่งมีผลแค่กับโหมด Agent
  แชทเท่านั้น (เข้าใจผิดในรอบตรวจสอบแรก แก้แล้ว)
- ต้อง reload แท็บ Flow ก่อนทุกครั้งที่ generate — prompt editor ทำงานถูกต้องเฉพาะตอนหน้าเพิ่ง load สดๆ
  ถ้ามีข้อความค้างจากรอบก่อน (แม้จะลบด้วย backspace แล้ว) editor จะเข้าสถานะที่ไม่ enable ปุ่มส่ง

## ทำไมต้องขอ permission "debugger" (chrome.debugger)

Flow's prompt editor **ปฏิเสธ synthetic input ทุกชนิด** — การตั้งค่าผ่าน DOM ตรงๆ, `dispatchEvent`,
หรือแม้แต่ `document.execCommand` ล้วนทำให้ข้อความปรากฏในกล่องได้ก็จริง แต่ปุ่มส่งจะยังคง
`aria-disabled="true"` เสมอ (ยืนยันด้วยการทดสอบจริง) เพราะ content script ของ extension ไม่มีทาง
dispatch **trusted** keyboard event ได้ (ข้อจำกัดความปลอดภัยของ Chrome เอง)

Extension จึงต้องใช้ `chrome.debugger` (Chrome DevTools Protocol) ยิง `Input.insertText` และ
`Input.dispatchMouseEvent` ซึ่งนับเป็น trusted input จริง — **ผลที่ตามมาคือ Chrome จะโชว์แถบแจ้งเตือน
"[ชื่อ extension] is debugging this browser" ที่ด้านบนแท็บ Flow ระหว่างที่กำลังสร้างสื่ออยู่**
หลีกเลี่ยงไม่ได้ เป็นกลไกความปลอดภัยของ Chrome เอง ไม่ใช่บั๊ก — extension จะ detach debugger ให้เอง
หลังงานเสร็จ (แถบแจ้งเตือนจะหายไป)

## การเชื่อมต่อ (Connect / Disconnect)

Extension **ไม่เชื่อมต่อ CLI อัตโนมัติตอนติดตั้งหรือเปิดเบราว์เซอร์** ต้องกดเชื่อมต่อเองเสมอ:

1. คลิกไอคอน extension เพื่อเปิด popup
2. กด **Connect** — extension จะเริ่มพยายามเชื่อมต่อ `ws://127.0.0.1:8765` (auto-retry ทุก 2 วิ จนกว่า CLI จะเปิด server)
3. กด **Disconnect** เมื่อไม่ต้องการให้ extension เชื่อมต่อ/รับคำสั่งอีก

สถานะ Connect ที่ตั้งไว้จะถูกจำไว้ (persist) แม้ Chrome จะพัก service worker หรือรีสตาร์ตเบราว์เซอร์ —
จนกว่าจะกด Disconnect เองเท่านั้นจึงจะหยุด

### ถ้ากด Connect แล้วหา CLI ไม่เจอ

popup จะตรวจจับเองว่า CLI ยังไม่ได้เปิด (ลอง connect ล้มเหลวอย่างน้อย 1 ครั้ง) แล้วโชว์กล่องคำแนะนำ
พร้อมคำสั่งที่ต้องรันและปุ่ม "คัดลอก" ให้ทันที — ไม่ต้องไปเปิด README เพื่อหาคำสั่งเอง
สรุปขั้นตอน: เปิด Terminal → รัน `iflow bridge` (หรือ `iflow generate` / `iflow bulk` ตรงๆ ก็ได้)
→ รอจนเห็น `extension เชื่อมต่อแล้ว ✓` ทั้งใน Terminal และจุดสถานะใน popup เปลี่ยนเป็นสีเขียว

## การทำงาน

- `background.js` เป็น service worker ที่เปิด WebSocket ไปหา `ws://127.0.0.1:8765`
  (i-flow CLI จะเปิด server ฝั่งนี้ไว้ตอนรันคำสั่ง `iflow bridge` หรือ `iflow generate` / `iflow bulk`)
  แต่จะเริ่มเชื่อมต่อก็ต่อเมื่อกด Connect ใน popup แล้วเท่านั้น
- เมื่อ CLI ส่งงานมา, extension จะเปิด/โฟกัสแท็บ Flow แล้วส่งคำสั่งไปยัง `content.js`
  ให้สลับไปโหมด "สร้างตรง", พิมพ์ prompt ผ่าน `chrome.debugger` (trusted input), กดสร้างผ่าน CDP click,
  แล้วรอผลลัพธ์ (ตรวจจากการปรากฏของ `<img>`/`<video>` ที่ src มี `media.getMediaUrlRedirect`)
  ก่อนรายงานผลกลับไปที่ CLI
- เมื่อสร้างเสร็จ `content.js` จะ fetch ไฟล์วิดีโอ/รูปภาพจากหน้า Flow แล้วส่งให้ `background.js`
  บันทึกลงเครื่องผ่าน `chrome.downloads.download()` โดยใช้ชื่อไฟล์/โฟลเดอร์ที่ CLI ระบุมา
  (path ที่ระบุจะสัมพัทธ์กับโฟลเดอร์ Downloads เริ่มต้นของ Chrome เสมอ — เป็นข้อจำกัดของ Chrome เอง)
- ค่าเริ่มต้นของการตั้งค่า (อัตราส่วน/จำนวน/โมเดล/ยืนยันก่อนสร้าง) ตั้งได้ในหน้า Options
  ให้ตรงกับที่ต้องการ ก่อนสั่งงานจาก CLI แบบไม่ระบุ option

## ข้อจำกัด / คำเตือน

- ใช้ได้เฉพาะกับบัญชีของคุณเองที่ login ไว้ในเบราว์เซอร์ — extension ไม่เก็บหรือส่ง credential ใดๆ
- การสร้างวิดีโอ/รูปภาพใช้เครดิตของบัญชี Google Labs ของคุณ ตรวจสอบโควตาก่อนรัน bulk จำนวนมาก
- ควรเริ่มจากโหมด "ยืนยันก่อนสร้าง: ทุกครั้ง" และ bulk queue เล็กๆ ก่อน เพื่อตรวจสอบว่า selector ทำงานถูกต้อง
- **ที่รู้อยู่แล้วว่ายังไม่สมบูรณ์:** `--video-count` อาจไม่ถูก apply ครบ 100% (ทดสอบจริงได้วิดีโอ 2 ตัว
  ตอนขอ 1 ตัว) — เกิดจาก popover ตั้งค่าอาจยังไม่ re-render ทันตอน content script คลิกเลือกจำนวน
  ยังไม่ได้แก้ เป็นจุดที่ควรตรวจสอบเพิ่มถ้าเจอปัญหาจำนวนสื่อไม่ตรงกับที่สั่ง
- **ความเสี่ยงที่ผลลัพธ์ปนกัน:** ถ้าใช้โปรเจกต์เดิมซ้ำหลายรอบติดกันเร็วๆ มีโอกาส (พบจริง) ที่ผลลัพธ์จาก
  generate รอบก่อนหน้าที่เพิ่งเสร็จ (server-side) มาโผล่ปนกับผลลัพธ์ของ prompt ใหม่ที่กำลังรอ —
  แก้แล้วโดย default จะ **เปิดโปรเจกต์ใหม่ที่ว่างเปล่าทุกครั้ง** ก่อนสร้าง (`--project new`)
  ถ้าต้องการความเร็วและยอมรับความเสี่ยงนี้ได้ ใช้ `--project current` เพื่อสร้างในโปรเจกต์ที่เปิดค้างอยู่แทน

### บันทึกบั๊กสำคัญ: อย่าใช้ `offsetParent` เช็คการมองเห็น

ปุ่ม "โปรเจ็กต์ใหม่" บนหน้า dashboard เป็นปุ่มลอย `position: fixed` — ซึ่งตาม spec ของเบราว์เซอร์
`element.offsetParent` จะเป็น `null` **เสมอ** สำหรับ `position: fixed` แม้ปุ่มจะมองเห็นและคลิกได้ปกติ
โค้ดเดิมใช้ `el.offsetParent !== null` เป็นตัวกรอง "มองเห็นได้ไหม" จึงตัดปุ่มนี้ทิ้ง **100% ทุกครั้ง**
(อาการ: "หา tile ไม่เจอ" ตลอด ทั้งที่เห็นปุ่มชัดเจนบนจอ และ selector/ข้อความไทยถูกต้องเป๊ะ)

ปัจจุบันใช้ helper `isVisible()` ใน `content.js` แทน (อิง `Element.checkVisibility()` เป็นหลัก)
**ถ้าจะเพิ่มโค้ดค้นหาอิลิเมนต์ใหม่ ให้ใช้ `isVisible()` เสมอ อย่ากลับไปใช้ `offsetParent`**

### บันทึกบั๊กสำคัญ: `role="alert"` ของ Next.js ไม่ใช่ error

หน้า Flow เป็น Next.js ซึ่งมี `<p id="__next-route-announcer__" role="alert" aria-live="assertive">`
ไว้ประกาศ "ชื่อหน้า" ให้ screen reader ทุกครั้งที่เปลี่ยนหน้าแบบ SPA — ตอนกดเข้าโปรเจกต์ใหม่
element นี้จะมีข้อความ = `document.title` ชั่วขณะ ทำให้ตัวตรวจ error เดิม (`[role="alert"]`)
อ่านมันเป็น error แล้วรายงานว่า "ผิดพลาด: Google Flow - สตูดิโอสร้างสรรค์ด้วย AI..."

`resultCardError` จึง exclude `#__next-route-announcer__` ออก และ `waitForResult` ยังกันซ้ำอีกชั้น
ด้วยการข้ามข้อความที่เท่ากับ `document.title` — **ถ้าจะแก้ตัวตรวจ error อย่าเผลอเอา 2 ชั้นนี้ออก**
