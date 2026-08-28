// selectors.js
// เก็บ selector ที่ใช้ควบคุม UI ของ Google Flow
//
// ค่าเหล่านี้ตรวจสอบกับหน้า Flow จริง (ที่ login แล้ว) ผ่าน Claude in Chrome เมื่อ 2026-08-27 —
// ไม่ใช่การเดาแบบเดิมอีกต่อไป โครงสร้างจริงที่เจอ:
//   - ช่อง prompt เป็น <div role="textbox" contenteditable="true"> (ไม่ใช่ textarea)
//   - ปุ่มส่ง/สร้าง เป็น <button> ที่ textContent เป๊ะๆ คือ "arrow_forwardสร้าง"
//     (material-icon ligature "arrow_forward" ต่อด้วยข้อความ "สร้าง" ไม่มี aria-label ให้ใช้)
//   - การตั้งค่า (อัตราส่วน/จำนวน/โมเดล/ยืนยันก่อนสร้าง) อยู่ใน "การตั้งค่า Agent" panel
//     ที่ต้องกดปุ่ม tune ("tuneการตั้งค่า") เปิดก่อน เป็นค่า default ของ Agent ที่ set ครั้งเดียว
//     ไม่ใช่ตัวเลือกต่อข้อความเหมือนที่เคยเดาไว้ — ในนั้นมี [role="radio"] 2 ตัว (ทุกครั้ง/ไม่เลย)
//     และปุ่ม .flow_tab_slider_trigger[role="tab"] เรียงกัน 15 ปุ่มตามลำดับตายตัว:
//     5 อัตราส่วนภาพ, 4 จำนวนภาพ, 2 อัตราส่วนวิดีโอ, 4 จำนวนวิดีโอ — ไม่มี aria-label ให้ใช้เช่นกัน
//     (เว็บนี้ใช้ styled-components hash class ที่เปลี่ยนได้ทุก deploy จึงพึ่ง role/class/ตำแหน่ง
//     ที่ค่อนข้าง stable กว่าแทน ไม่พึ่ง class hash)
//
// อัปเดต 2026-08-28 (รอบ 3, ยืนยันด้วยการ generate จริงสำเร็จครบ pipeline ทั้งสั่ง/พิมพ์/คลิก/ดาวน์โหลด):
//   - กล่อง prompt มี 2 โหมด: "Agent" (แชทกับผู้ช่วย AI — ปุ่มส่งไม่ enable ให้สร้างสื่อจริง) กับ
//     โหมด "สร้างตรง" (มี chip โมเดล/อัตราส่วน/จำนวนโชว์ เช่น "Nano Banana 2 x2" — ปุ่มส่ง enable จริง)
//     ต้องกดปุ่มที่ textContent ตรงเป๊ะ "Agent" เพื่อสลับโหมดก่อนเสมอถ้ายังอยู่โหมด Agent
//   - "การตั้งค่า Agent" panel (เปิดจากปุ่ม tune) เป็นค่า default ของ "Agent" โหมดแชทเท่านั้น
//     ไม่มีผลกับโหมด "สร้างตรง" เลย — settingsToggleExactText/settingsSaveExactText/confirmRadioTexts/
//     tabSliderGroups ด้านล่างเป็นซากจากรอบก่อนที่เข้าใจผิด เก็บไว้เผื่ออ้างอิง ไม่ได้ใช้งานจริงแล้ว
//   - การตั้งค่าจริงของโหมด "สร้างตรง" อยู่ใน popover ที่เปิดจาก chip สรุปค่า (findDirectModeChip ใน
//     content.js) มีแท็บ "รูปภาพ"/"วิดีโอ" ให้สลับ แล้ว re-render ตัวเลือก (อัตราส่วน/ความละเอียด/ความยาว/
//     จำนวน) ใหม่ตามประเภทที่เลือก — ไม่ต้องเดา group ตามตำแหน่งเหมือน Agent panel เพราะเห็นแค่ประเภทเดียว
//     ในตัว DOM ต่อครั้ง ไม่ชนกัน (ดู applySettings ใน content.js)
//   - สำคัญมาก: Flow's prompt editor ปฏิเสธ synthetic input ทุกชนิด (การตั้ง .value/.innerText ตรงๆ,
//     dispatchEvent, document.execCommand) ปุ่มส่งจะยังคง aria-disabled="true" เสมอแม้ข้อความจะโชว์ในกล่อง
//     ต้องพิมพ์ผ่าน chrome.debugger (CDP Input.insertText) ซึ่งเป็น trusted input จริงเท่านั้นถึงจะ enable ปุ่มได้
//     ห้ามแตะ .innerText/.textContent ตรงๆ เด็ดขาด (ทำให้ editor พัง) ล้างข้อความเดิมด้วย CDP Backspace เท่านั้น
//   - ต้อง reload แท็บ Flow ก่อนทุกครั้งที่ generate (ดู background.js) เพราะ prompt editor ทำงานถูกต้อง
//     เฉพาะตอนหน้าเพิ่ง load สดๆ เท่านั้น — ถ้ามีข้อความค้างจากรอบก่อน editor จะเข้าสถานะแปลกๆ ไม่ enable ปุ่ม
//   - คลิกปุ่มส่งต้องใช้ CDP Input.dispatchMouseEvent พร้อม mousemove นำและ dwell time ~80ms ระหว่าง
//     press/release (คลิกแบบไม่มี dwell time ปุ่มไม่ react เลยแม้จะ enable อยู่แล้วก็ตาม)
//   - ผลลัพธ์ที่สร้างเสร็จเป็น <img>/<video> ที่ src มี "media.getMediaUrlRedirect" อยู่เสมอ (endpoint
//     เสิร์ฟ media จริงของ Google) ใช้ pattern นี้ตรวจจับผลลัพธ์แทนการเดา wrapper class

const DEFAULT_SELECTORS = {
  // ช่องพิมพ์ prompt หลัก — ยืนยันแล้วว่าเป็นตัวเดียวบนหน้า
  promptInput: 'div[role="textbox"][contenteditable="true"]',

  // ปุ่ม "สร้าง" (ลูกศรส่ง) — จับคู่ textContent เป๊ะๆ ด้วย JS ไม่ใช่ CSS (ดู findExactText ใน content.js)
  generateButtonExactText: "arrow_forwardสร้าง",

  // ปุ่มสลับโหมด Agent (แชท) <-> สร้างตรง — ต้องอยู่โหมด "สร้างตรง" เท่านั้นปุ่มส่งถึงจะ enable
  agentModeToggleExactText: "Agent",

  // ปุ่มเปิด "การตั้งค่า Agent" panel
  settingsToggleExactText: "tuneการตั้งค่า",

  // ปุ่ม "บันทึก" ใน panel การตั้งค่า
  settingsSaveExactText: "บันทึก",

  // [role="radio"] 2 ตัวใน panel เรียงตามลำดับนี้เสมอ
  confirmRadioTexts: { always: "ทุกครั้ง", never: "ไม่เลย" },

  // .flow_tab_slider_trigger[role="tab"] ทั้งหมดใน panel เรียงเป็น 4 กลุ่มตามลำดับนี้เสมอ
  tabSliderSelector: '.flow_tab_slider_trigger[role="tab"]',
  tabSliderGroups: { imageRatio: 5, imageCount: 4, videoRatio: 2, videoCount: 4 },

  // ปุ่ม dropdown เลือกโมเดล 2 ปุ่มใน panel (เรียง: ภาพ แล้วค่อยวิดีโอ) — จับด้วย textContent ที่มี
  // "arrow_drop_down" (ปุ่มอื่นใน panel ไม่มี pattern นี้)
  modelDropdownMarker: "arrow_drop_down",
  modelOptionList: '[role="option"], [role="menuitem"]',

  // ปุ่มยืนยันใน dialog ที่อาจโผล่มาก่อนสร้าง (เมื่อ confirmBeforeCreate = always) — ยังไม่ยืนยันจริง
  confirmDialogButton:
    'div[role="dialog"] button[aria-label*="Create" i], div[role="dialog"] button[aria-label*="สร้าง" i]',

  // สื่อผลลัพธ์ที่สร้างเสร็จ — ยืนยันแล้วว่า src ของ media จริงมี pattern นี้เสมอ
  // แยก tag ตามประเภทเสมอ (อย่ารวม img+video เป็น selector เดียว) เพราะโปรเจกต์เดิมที่ reuse ซ้ำ
  // อาจมีรูปภาพเก่าจากรอบก่อนค้างอยู่ในหน้าเดียวกับผลวิดีโอใหม่ — ถ้าขอวิดีโอต้องมองแค่ <video> เท่านั้น
  // ไม่งั้นรูปเก่า (หรือแม้แต่ poster thumbnail ของวิดีโอใหม่เอง) จะถูกนับเป็นผลลัพธ์ปนไปด้วย
  resultMediaSelectorByType: {
    video: 'video[src*="media.getMediaUrlRedirect"]',
    image: 'img[src*="media.getMediaUrlRedirect"]',
  },
  // ต้อง exclude #__next-route-announcer__ ออกเสมอ — เป็น element ของ Next.js เองที่มี role="alert"
  // ไว้ประกาศ "ชื่อหน้า" ให้ screen reader ทุกครั้งที่เปลี่ยนหน้าแบบ SPA ไม่ใช่ error ของแอพ
  // (เจอเคสจริง: หลังกดเข้าโปรเจกต์ใหม่ ตัวนี้มีข้อความชื่อหน้าเว็บ แล้วถูกอ่านเป็น error message)
  resultCardError: '[data-testid*="error" i], [role="alert"]:not(#__next-route-announcer__)',
};

// โหลด selector ที่ผู้ใช้ override ไว้ (ถ้ามี) แล้ว merge ทับ default
async function getSelectors() {
  const stored = await chrome.storage.local.get("selectorOverrides");
  const overrides = stored.selectorOverrides || {};
  return { ...DEFAULT_SELECTORS, ...overrides };
}

if (typeof module !== "undefined") {
  module.exports = { DEFAULT_SELECTORS };
}
