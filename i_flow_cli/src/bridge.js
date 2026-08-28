const { WebSocketServer, WebSocket } = require("ws");
const crypto = require("crypto");

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Bridge ทำงานได้สองโหมด เพื่อให้ CLI (`iflow generate`/`bulk`/`bridge`) และ MCP server
// เรียกพร้อมกันได้โดยไม่ชนกัน:
//
//  - "host": ตัวแรกที่ bind พอร์ตสำเร็จ กลายเป็น hub ที่ extension เชื่อมต่อเข้ามาจริง
//            และรับ job จากทั้งของตัวเอง (local) และจาก client อื่นๆ ที่ join เข้ามา (remote) แล้ว relay ให้ extension
//  - "client": ถ้า bind พอร์ตไม่ได้ (EADDRINUSE แปลว่ามี host อื่นถืออยู่แล้ว เช่น `iflow bridge` ที่เปิดค้างไว้
//              หรืออีก process หนึ่งกำลังรันอยู่) จะต่อเข้าไปเป็น client ของ hub นั้นแทน แล้วส่ง job ผ่าน hub
//              ให้ extension ตัวเดียวกันทำงานให้ — ไม่ต้อง error / ไม่ต้องรอให้ host ว่างก่อน
class Bridge {
  constructor(port) {
    this.port = port;
    this.mode = null; // "host" | "client"

    // host mode
    this.wss = null;
    this.extSocket = null;
    this.jobRoutes = new Map(); // jobId -> { type: "local", onMessage } | { type: "remote", socket }

    // client mode
    this.hubSocket = null;
    this.clientRoutes = new Map(); // jobId -> onMessage
  }

  async start() {
    try {
      await this._startAsHost();
      this.mode = "host";
    } catch (e) {
      if (e && e.code === "EADDRINUSE") {
        await this._startAsClient();
        this.mode = "client";
      } else {
        throw e;
      }
    }
    return this;
  }

  _startAsHost() {
    return new Promise((resolve, reject) => {
      const wss = new WebSocketServer({ port: this.port, host: "127.0.0.1" });
      wss.on("listening", () => {
        this.wss = wss;
        resolve();
      });
      wss.on("error", reject);
      wss.on("connection", (socket) => {
        const state = { role: null };
        socket.on("message", (raw) => {
          let msg;
          try {
            msg = JSON.parse(raw.toString());
          } catch (e) {
            return;
          }

          if (msg.type === "hello") {
            state.role = msg.role === "extension" ? "extension" : "client";
            if (state.role === "extension") {
              this.extSocket = socket;
              socket.on("close", () => {
                if (this.extSocket === socket) this.extSocket = null;
              });
            }
            return;
          }

          if (state.role === "extension") this._onExtensionMessage(msg);
          else this._onSubmitterMessage(socket, msg);
        });
      });
    });
  }

  _startAsClient() {
    return new Promise((resolve, reject) => {
      const hub = new WebSocket(`ws://127.0.0.1:${this.port}`);
      hub.on("open", () => {
        this.hubSocket = hub;
        hub.send(JSON.stringify({ type: "hello", role: "client" }));
        resolve();
      });
      hub.on("error", reject);
      hub.on("message", (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw.toString());
        } catch (e) {
          return;
        }
        if (msg.type === "job_status" || msg.type === "item_status") {
          const onMessage = this.clientRoutes.get(msg.jobId);
          if (onMessage) {
            onMessage(msg);
            if (msg.type === "job_status" && (msg.state === "done" || msg.state === "error")) {
              this.clientRoutes.delete(msg.jobId);
            }
          }
        }
      });
    });
  }

  // เรียกเมื่อ host ได้ข้อความจาก extension (job_status/item_status) — route กลับไปหาผู้สร้าง job นั้น
  // ไม่ว่าจะเป็น local (host เรียก runJob เอง) หรือ remote (client ที่ join เข้ามา)
  _onExtensionMessage(msg) {
    if (msg.type !== "job_status" && msg.type !== "item_status") return;
    const route = this.jobRoutes.get(msg.jobId);
    if (!route) return;
    if (route.type === "local") {
      route.onMessage(msg);
    } else {
      try {
        route.socket.send(JSON.stringify(msg));
      } catch (e) {
        // client หลุดไปแล้ว ไม่ต้องทำอะไรต่อ
      }
    }
    if (msg.type === "job_status" && (msg.state === "done" || msg.state === "error")) {
      this.jobRoutes.delete(msg.jobId);
    }
  }

  // เรียกเมื่อ host ได้ข้อความจาก client อื่นที่ join เข้ามา (submit_job / forward_calibrate)
  _onSubmitterMessage(socket, msg) {
    if (msg.type === "submit_job") {
      const { jobId, items, settings } = msg;
      if (!this.extSocket || this.extSocket.readyState !== WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            type: "job_status",
            jobId,
            state: "error",
            message:
              "ยังไม่มี i-Flow Bridge extension เชื่อมต่อเข้ามา — เปิด Chrome, กด Connect ใน popup ของ extension, " +
              "และเปิดแท็บ https://labs.google/fx/th/tools/flow ทิ้งไว้",
          })
        );
        return;
      }
      this.jobRoutes.set(jobId, { type: "remote", socket });
      this.extSocket.send(JSON.stringify({ type: "job", jobId, items, settings }));
      return;
    }
    if (msg.type === "forward_calibrate") {
      if (this.extSocket && this.extSocket.readyState === WebSocket.OPEN) {
        this.extSocket.send(JSON.stringify({ type: "calibrate", target: msg.target }));
      }
    }
  }

  stop() {
    return new Promise((resolve) => {
      if (this.mode === "client") {
        if (this.hubSocket) {
          this.hubSocket.terminate();
          this.hubSocket = null;
        }
        return resolve();
      }
      if (!this.wss) return resolve();
      this.wss.close(() => resolve());
      // wss.close() ไม่ปิด socket ที่เชื่อมต่ออยู่ (เช่น extension) ทำให้ callback ค้าง
      // เพราะ http server รอทุก connection ปิดก่อน — จึงต้อง terminate เองด้วย
      for (const client of this.wss.clients) client.terminate();
    });
  }

  async waitForExtension(timeoutMs = 15000) {
    if (this.mode === "client") {
      // ต่อกับ hub สำเร็จแล้วตั้งแต่ start() — ส่วนว่า hub มี extension เชื่อมต่ออยู่จริงไหม
      // จะรู้ผลตอน submit_job (hub จะตอบ job_status error ทันทีถ้ายังไม่มี extension)
      if (this.hubSocket && this.hubSocket.readyState === WebSocket.OPEN) return;
      throw new Error("เชื่อมต่อกับ i-flow bridge หลัก (hub) ที่พอร์ตนี้ไม่สำเร็จ");
    }
    const start = Date.now();
    while (!this.extSocket || this.extSocket.readyState !== WebSocket.OPEN) {
      if (Date.now() - start > timeoutMs) {
        throw new Error(
          "ยังไม่มี i-Flow Bridge extension เชื่อมต่อเข้ามา — เปิด Chrome, โหลด extension (chrome://extensions), " +
            "กด Connect ใน popup ของ extension, และเปิดแท็บ https://labs.google/fx/th/tools/flow ทิ้งไว้"
        );
      }
      await sleep(300);
    }
  }

  // ส่งงานหนึ่งชุด (items หลายรายการ = bulk, หนึ่งรายการ = single) แล้ว stream progress ผ่าน onEvent
  async runJob(items, settings, onEvent) {
    await this.waitForExtension();
    return this.mode === "client"
      ? this._runJobAsClient(items, settings, onEvent)
      : this._runJobAsHost(items, settings, onEvent);
  }

  _runJobAsHost(items, settings, onEvent) {
    const jobId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const results = new Array(items.length).fill(null);
      const onMessage = (msg) => {
        if (msg.type === "job_status") {
          onEvent && onEvent(msg);
          if (msg.state === "error") reject(new Error(msg.message || "job error"));
          if (msg.state === "done") resolve(results);
        } else if (msg.type === "item_status") {
          results[msg.index] = {
            state: msg.state,
            message: msg.message,
            media: msg.media,
            savedFiles: msg.savedFiles,
            prompt: msg.prompt,
          };
          onEvent && onEvent(msg);
        }
      };
      this.jobRoutes.set(jobId, { type: "local", onMessage });
      this.extSocket.send(JSON.stringify({ type: "job", jobId, items, settings }));
    });
  }

  _runJobAsClient(items, settings, onEvent) {
    const jobId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const results = new Array(items.length).fill(null);
      this.clientRoutes.set(jobId, (msg) => {
        if (msg.type === "job_status") {
          onEvent && onEvent(msg);
          if (msg.state === "error") reject(new Error(msg.message || "job error"));
          if (msg.state === "done") resolve(results);
        } else if (msg.type === "item_status") {
          results[msg.index] = {
            state: msg.state,
            message: msg.message,
            media: msg.media,
            savedFiles: msg.savedFiles,
            prompt: msg.prompt,
          };
          onEvent && onEvent(msg);
        }
      });
      this.hubSocket.send(JSON.stringify({ type: "submit_job", jobId, items, settings }));
    });
  }

  async calibrate(target) {
    await this.waitForExtension();
    if (this.mode === "client") {
      this.hubSocket.send(JSON.stringify({ type: "forward_calibrate", target }));
    } else {
      this.extSocket.send(JSON.stringify({ type: "calibrate", target }));
    }
  }
}

module.exports = { Bridge };
