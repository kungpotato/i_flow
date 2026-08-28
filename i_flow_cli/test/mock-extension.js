// สคริปต์ทดสอบ: จำลอง extension เชื่อมต่อเข้ามาที่ bridge แล้วตอบ job ปลอมๆ
const WebSocket = require("ws");
const ws = new WebSocket("ws://127.0.0.1:8765");

ws.on("open", () => {
  console.log("[mock-ext] connected");
  ws.send(JSON.stringify({ type: "hello", role: "extension", version: "mock" }));
});
ws.on("message", (raw) => {
  const msg = JSON.parse(raw.toString());
  console.log("[mock-ext] got", msg.type);
  if (msg.type === "job") {
    ws.send(JSON.stringify({ type: "job_status", jobId: msg.jobId, state: "started", total: msg.items.length }));
    msg.items.forEach((item, i) => {
      ws.send(JSON.stringify({ type: "item_status", jobId: msg.jobId, index: i, state: "start", prompt: item.prompt }));
      ws.send(
        JSON.stringify({
          type: "item_status",
          jobId: msg.jobId,
          index: i,
          state: "done",
          media: ["blob://fake"],
          savedFiles: [`${item.downloadDir}/fake-file-${i}.mp4`],
        })
      );
    });
    ws.send(JSON.stringify({ type: "job_status", jobId: msg.jobId, state: "done" }));
  }
});
