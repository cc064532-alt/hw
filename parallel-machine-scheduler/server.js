const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { solveAndBuildTimeline } = require("./scheduler");

const PORT = Number(process.env.PORT || 8765);
const HOST = process.env.HOST || "0.0.0.0";
const STATIC_DIR = path.join(__dirname, "static");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const PRESETS = [
  {
    id: "default",
    label: "預設範例：8 Lot / 2 機台（封測測試站）",
    num_machines: 2,
    setup_time: 15.0,
    lots: [
      { name: "Lot 0", product: "PKG-A", proc_time: 40, weight: 3.0 },
      { name: "Lot 1", product: "PKG-B", proc_time: 30, weight: 1.0 },
      { name: "Lot 2", product: "PKG-A", proc_time: 50, weight: 2.5 },
      { name: "Lot 3", product: "PKG-C", proc_time: 25, weight: 1.0 },
      { name: "Lot 4", product: "PKG-B", proc_time: 45, weight: 1.5 },
      { name: "Lot 5", product: "PKG-A", proc_time: 35, weight: 2.0 },
      { name: "Lot 6", product: "PKG-C", proc_time: 20, weight: 1.0 },
      { name: "Lot 7", product: "PKG-B", proc_time: 30, weight: 1.2 },
    ],
  },
  {
    id: "rush_orders",
    label: "急單混線：10 Lot / 3 機台",
    num_machines: 3,
    setup_time: 20.0,
    lots: [
      { name: "HOT-01", product: "QFN-48", proc_time: 35, weight: 5.0 },
      { name: "STD-02", product: "BGA-144", proc_time: 45, weight: 1.0 },
      { name: "HOT-03", product: "BGA-144", proc_time: 30, weight: 4.2 },
      { name: "STD-04", product: "QFN-48", proc_time: 25, weight: 1.2 },
      { name: "STD-05", product: "WLCSP", proc_time: 50, weight: 1.5 },
      { name: "HOT-06", product: "WLCSP", proc_time: 20, weight: 4.5 },
      { name: "STD-07", product: "QFN-48", proc_time: 40, weight: 1.0 },
      { name: "STD-08", product: "BGA-144", proc_time: 35, weight: 1.8 },
      { name: "EXP-09", product: "QFN-48", proc_time: 28, weight: 3.2 },
      { name: "STD-10", product: "WLCSP", proc_time: 32, weight: 1.1 },
    ],
  },
  {
    id: "high_mix",
    label: "高混合度產線：12 Lot / 4 機台",
    num_machines: 4,
    setup_time: 12.0,
    lots: [
      { name: "WAF-01", product: "PKG-A", proc_time: 30, weight: 2.5 },
      { name: "WAF-02", product: "PKG-B", proc_time: 42, weight: 1.4 },
      { name: "WAF-03", product: "PKG-C", proc_time: 25, weight: 3.0 },
      { name: "WAF-04", product: "PKG-D", proc_time: 38, weight: 1.2 },
      { name: "WAF-05", product: "PKG-A", proc_time: 22, weight: 2.8 },
      { name: "WAF-06", product: "PKG-B", proc_time: 36, weight: 1.8 },
      { name: "WAF-07", product: "PKG-C", proc_time: 44, weight: 1.0 },
      { name: "WAF-08", product: "PKG-D", proc_time: 28, weight: 2.2 },
      { name: "WAF-09", product: "PKG-A", proc_time: 35, weight: 1.6 },
      { name: "WAF-10", product: "PKG-C", proc_time: 18, weight: 3.5 },
      { name: "WAF-11", product: "PKG-D", proc_time: 30, weight: 1.1 },
      { name: "WAF-12", product: "PKG-B", proc_time: 26, weight: 2.0 },
    ],
  },
];

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error("請求內容過大"));
      }
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(raw || "{}"));
      } catch {
        reject(new Error("無效的 JSON 格式"));
      }
    });
    req.on("error", reject);
  });
}

function serveStatic(reqPath, res) {
  const relPath =
    reqPath === "/"
      ? "index.html"
      : reqPath.replace(/^\/static\//, "").replace(/^\/+/, "");
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
  const fullPath = path.join(STATIC_DIR, safePath);

  if (!fullPath.startsWith(STATIC_DIR) || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const ext = path.extname(fullPath);
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
  });
  fs.createReadStream(fullPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/api/health") {
    return sendJson(res, 200, { status: "ok" });
  }

  if (req.method === "GET" && url.pathname === "/api/presets") {
    return sendJson(res, 200, { presets: PRESETS });
  }

  if (req.method === "POST" && url.pathname === "/api/optimize") {
    try {
      const body = await readJsonBody(req);
      const numMachines = Number(body.num_machines);
      const setupTime = Number(body.setup_time);
      const mode = body.mode === "original" ? "original" : "balanced";
      const lots = body.lots;

      if (!Number.isInteger(numMachines) || numMachines < 1 || numMachines > 12) {
        return sendJson(res, 400, { detail: "平行機台數量須為 1 到 12 的整數。" });
      }
      if (Number.isNaN(setupTime) || setupTime < 0) {
        return sendJson(res, 400, { detail: "換線時間不可為負數。" });
      }

      const result = await solveAndBuildTimeline({
        lots,
        numMachines,
        setupTime,
        mode,
      });
      return sendJson(res, 200, result);
    } catch (err) {
      return sendJson(res, 400, { detail: err.message || "排程求解失敗" });
    }
  }

  if (req.method === "GET") {
    return serveStatic(url.pathname, res);
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not Found");
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Local URL: http://127.0.0.1:${PORT}`);
    const nets = os.networkInterfaces();
    for (const [name, addrs] of Object.entries(nets)) {
      for (const addr of addrs || []) {
        if (addr.family === "IPv4" && !addr.internal) {
          console.log(`LAN URL (${name}): http://${addr.address}:${PORT}`);
        }
      }
    }
  });
}

module.exports = { server, PRESETS };
