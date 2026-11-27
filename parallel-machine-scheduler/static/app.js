const PRESET_SELECT = document.getElementById("presetSelect");
const NUM_MACHINES_INPUT = document.getElementById("numMachines");
const SETUP_TIME_INPUT = document.getElementById("setupTime");
const OBJECTIVE_MODE_SELECT = document.getElementById("objectiveMode");
const LOTS_TBODY = document.getElementById("lotsTbody");
const LOT_COUNT_HINT = document.getElementById("lotCountHint");
const ERROR_BANNER = document.getElementById("errorBanner");
const RUN_BTN = document.getElementById("runBtn");
const BTN_SPINNER = document.getElementById("btnSpinner");
const RUN_BTN_TEXT = document.getElementById("runBtnText");
const ADD_LOT_BTN = document.getElementById("addLotBtn");
const ADD_RANDOM_LOT_BTN = document.getElementById("addRandomLotBtn");
const EXPORT_CSV_BTN = document.getElementById("exportCsvBtn");
const GANTT_CONTAINER = document.getElementById("ganttContainer");
const PRODUCT_LEGEND = document.getElementById("productLegend");
const MACHINE_DETAILS_GRID = document.getElementById("machineDetailsGrid");
const TOOLTIP = document.getElementById("tooltip");

const PRODUCT_PALETTE = {
  "PKG-A": "#2563eb",
  "PKG-B": "#059669",
  "PKG-C": "#7c3aed",
  "PKG-D": "#e11d48",
  "QFN-48": "#0284c7",
  "BGA-144": "#0d9488",
  "WLCSP": "#9333ea",
};

const FALLBACK_COLORS = [
  "#2563eb",
  "#059669",
  "#7c3aed",
  "#db2777",
  "#0891b2",
  "#ea580c",
  "#4f46e5",
  "#16a34a",
];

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

let lots = [];
let lastResult = null;
let selectedProduct = null;
let solverWorker = null;
let nextRequestId = 1;
const pendingRequests = new Map();

function getSolverWorker() {
  if (!solverWorker) {
    solverWorker = new Worker(new URL("./solver-worker.js", import.meta.url), {
      type: "module",
    });
    solverWorker.onmessage = (event) => {
      const { id, ok, data, error } = event.data;
      const pending = pendingRequests.get(id);
      if (!pending) return;
      pendingRequests.delete(id);
      if (ok) pending.resolve(data);
      else pending.reject(new Error(error || "排程求解失敗"));
    };
    solverWorker.onerror = (err) => {
      for (const [, pending] of pendingRequests) {
        pending.reject(new Error(err.message || "瀏覽器求解器載入失敗"));
      }
      pendingRequests.clear();
      solverWorker = null;
    };
  }
  return solverWorker;
}

function solveInBrowser(payload) {
  return new Promise((resolve, reject) => {
    const id = nextRequestId++;
    pendingRequests.set(id, { resolve, reject });
    getSolverWorker().postMessage({ id, payload });
  });
}

function getProductColor(product) {
  if (PRODUCT_PALETTE[product]) return PRODUCT_PALETTE[product];
  let hash = 0;
  for (let i = 0; i < product.length; i++) {
    hash = (hash * 31 + product.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}

function showError(msg) {
  if (!msg) {
    ERROR_BANNER.hidden = true;
    ERROR_BANNER.textContent = "";
    return;
  }
  ERROR_BANNER.hidden = false;
  ERROR_BANNER.textContent = msg;
}

function renderLotsTable() {
  LOTS_TBODY.innerHTML = "";
  lots.forEach((lot, idx) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="row-index">${idx + 1}</td>
      <td><input class="cell-input" data-idx="${idx}" data-field="name" type="text" value="${escapeHtml(lot.name)}" /></td>
      <td><input class="cell-input" data-idx="${idx}" data-field="product" type="text" value="${escapeHtml(lot.product)}" /></td>
      <td><input class="cell-input num" data-idx="${idx}" data-field="proc_time" type="number" min="1" step="1" value="${lot.proc_time}" /></td>
      <td><input class="cell-input num" data-idx="${idx}" data-field="weight" type="number" min="0" step="0.1" value="${lot.weight}" /></td>
      <td><button class="delete-btn" data-idx="${idx}" type="button" title="刪除">✕</button></td>
    `;
    LOTS_TBODY.appendChild(tr);
  });

  LOT_COUNT_HINT.textContent = `目前共 ${lots.length} 筆 Lot（建議 ≤ 16 筆以維持秒級 MILP 求解）`;
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

LOTS_TBODY.addEventListener("input", (e) => {
  const target = e.target;
  if (!(target instanceof HTMLInputElement)) return;
  const idx = Number(target.dataset.idx);
  const field = target.dataset.field;
  if (Number.isNaN(idx) || !field || !lots[idx]) return;

  if (field === "proc_time" || field === "weight") {
    lots[idx][field] = Number(target.value);
  } else {
    lots[idx][field] = target.value;
  }
});

LOTS_TBODY.addEventListener("click", (e) => {
  const btn = e.target.closest(".delete-btn");
  if (!btn) return;
  if (lots.length <= 1) {
    showError("至少需保留 1 筆 Lot 才能執行排程。");
    return;
  }
  const idx = Number(btn.dataset.idx);
  lots.splice(idx, 1);
  showError("");
  renderLotsTable();
});

ADD_LOT_BTN.addEventListener("click", () => {
  if (lots.length >= 20) {
    showError("目前網頁版上限為 20 筆 Lot。");
    return;
  }
  const nextIdx = lots.length;
  lots.push({
    name: `Lot ${nextIdx}`,
    product: "PKG-A",
    proc_time: 30,
    weight: 1.5,
  });
  showError("");
  renderLotsTable();
});

ADD_RANDOM_LOT_BTN.addEventListener("click", () => {
  if (lots.length >= 20) {
    showError("目前網頁版上限為 20 筆 Lot。");
    return;
  }
  const existingProducts = [...new Set(lots.map((l) => l.product).filter(Boolean))];
  const pool = existingProducts.length ? existingProducts : ["PKG-A", "PKG-B", "PKG-C"];
  const prod = pool[Math.floor(Math.random() * pool.length)];
  const proc = [20, 25, 30, 35, 40, 45, 50][Math.floor(Math.random() * 7)];
  const weight = Number((1 + Math.random() * 2.5).toFixed(1));
  lots.push({
    name: `Lot ${lots.length}`,
    product: prod,
    proc_time: proc,
    weight,
  });
  showError("");
  renderLotsTable();
});

function loadPreset(presetId) {
  const found = PRESETS.find((p) => p.id === presetId) || PRESETS[0];
  if (!found) return;
  NUM_MACHINES_INPUT.value = String(found.num_machines);
  SETUP_TIME_INPUT.value = String(found.setup_time);
  lots = found.lots.map((l) => ({ ...l }));
  selectedProduct = null;
  showError("");
  renderLotsTable();
}

PRESET_SELECT.addEventListener("change", () => {
  loadPreset(PRESET_SELECT.value);
  runOptimization();
});

function setLoading(isLoading) {
  RUN_BTN.disabled = isLoading;
  BTN_SPINNER.hidden = !isLoading;
  RUN_BTN_TEXT.textContent = isLoading ? "MILP 求解中..." : "執行 MILP 最佳化排程";
}

async function runOptimization() {
  showError("");
  const numMachines = Number(NUM_MACHINES_INPUT.value);
  const setupTime = Number(SETUP_TIME_INPUT.value);

  if (!Number.isInteger(numMachines) || numMachines < 1 || numMachines > 12) {
    showError("平行機台數量須為 1 到 12 的整數。");
    return;
  }
  if (Number.isNaN(setupTime) || setupTime < 0) {
    showError("換線時間不可為負數。");
    return;
  }

  for (let i = 0; i < lots.length; i++) {
    const l = lots[i];
    if (!String(l.name).trim() || !String(l.product).trim()) {
      showError(`第 ${i + 1} 筆 Lot 的名稱與產品型號不可為空白。`);
      return;
    }
    if (!(Number(l.proc_time) > 0)) {
      showError(`第 ${i + 1} 筆 Lot 的加工時間必須大於 0。`);
      return;
    }
    if (Number.isNaN(Number(l.weight)) || Number(l.weight) < 0) {
      showError(`第 ${i + 1} 筆 Lot 的權重不可為負數。`);
      return;
    }
  }

  setLoading(true);
  try {
    const data = await solveInBrowser({
      num_machines: numMachines,
      setup_time: setupTime,
      mode: OBJECTIVE_MODE_SELECT.value,
      lots: lots.map((l) => ({
        name: String(l.name).trim(),
        product: String(l.product).trim(),
        proc_time: Number(l.proc_time),
        weight: Number(l.weight),
      })),
    });

    lastResult = data;
    renderResults(data);
  } catch (err) {
    showError(err.message || "瀏覽器端求解失敗");
  } finally {
    setLoading(false);
  }
}

function renderResults(data) {
  const { summary, machines } = data;

  document.getElementById("kpiMakespan").textContent = `${summary.makespan} 分鐘`;
  document.getElementById("kpiProcVsSetup").textContent =
    `總加工 ${summary.total_proc_time}m ＋ 總換線 ${summary.total_setup_time}m`;

  document.getElementById("kpiChangeovers").textContent =
    `${summary.total_changeovers} 次 (${summary.total_setup_time}m)`;
  document.getElementById("kpiSetupUnit").textContent =
    `單次換線懲罰 ${summary.setup_time_per_changeover} 分鐘`;

  document.getElementById("kpiWeightedCost").textContent =
    summary.total_weighted_completion.toLocaleString("zh-TW");

  document.getElementById("kpiObjective").textContent =
    summary.objective_value !== null ? summary.objective_value.toFixed(2) : "--";
  document.getElementById("kpiSolverMeta").textContent =
    `${summary.optimal ? "最佳解 (Optimal)" : "時間內最佳可行解"} · ${summary.solve_time_ms} ms`;

  renderLegend(machines);
  renderGantt(machines, summary.makespan);
  renderMachineDetails(machines);
}

function renderLegend(machines) {
  const products = [...new Set(machines.flatMap((m) => m.items.map((it) => it.product)))];
  PRODUCT_LEGEND.innerHTML = "";

  products.forEach((prod) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = `legend-item${selectedProduct === prod ? " active" : ""}`;
    item.innerHTML = `<span class="legend-swatch" style="background:${getProductColor(prod)}"></span>${escapeHtml(prod)}`;
    item.addEventListener("click", () => {
      selectedProduct = selectedProduct === prod ? null : prod;
      renderLegend(lastResult.machines);
      renderGantt(lastResult.machines, lastResult.summary.makespan);
    });
    PRODUCT_LEGEND.appendChild(item);
  });

  const setupLegend = document.createElement("span");
  setupLegend.className = "legend-item";
  setupLegend.innerHTML = `<span class="legend-swatch setup"></span>換線 (Setup)`;
  PRODUCT_LEGEND.appendChild(setupLegend);
}

function renderGantt(machines, makespan) {
  const scaleMax = Math.max(makespan, 1);
  const tickCount = 6;
  const wrapper = document.createElement("div");
  wrapper.className = "gantt-wrapper";

  const rulerRow = document.createElement("div");
  rulerRow.className = "gantt-ruler-row";
  rulerRow.innerHTML = `<div></div>`;
  const rulerTrack = document.createElement("div");
  rulerTrack.className = "gantt-ruler-track";

  for (let t = 0; t <= tickCount; t++) {
    const val = Math.round((scaleMax * t) / tickCount);
    const pct = (t / tickCount) * 100;
    const tick = document.createElement("span");
    tick.className = "gantt-tick";
    tick.style.left = `${pct}%`;
    tick.textContent = `${val}m`;
    rulerTrack.appendChild(tick);
  }
  rulerRow.appendChild(rulerTrack);
  wrapper.appendChild(rulerRow);

  machines.forEach((machine) => {
    const row = document.createElement("div");
    row.className = "gantt-row";

    const label = document.createElement("div");
    label.className = "gantt-machine-label";
    label.innerHTML = `
      <strong>${escapeHtml(machine.machine_label)}</strong>
      <span>完工 ${machine.completion_time}m · ${machine.items.length} Lots</span>
    `;
    row.appendChild(label);

    const track = document.createElement("div");
    track.className = "gantt-track";

    machine.items.forEach((item) => {
      if (item.is_changeover && item.setup_time > 0) {
        const sBlock = document.createElement("div");
        sBlock.className = "gantt-block setup-block";
        sBlock.style.left = `${(item.setup_start / scaleMax) * 100}%`;
        sBlock.style.width = `${(item.setup_time / scaleMax) * 100}%`;
        sBlock.innerHTML = `<span class="gantt-block-title">${item.setup_time}m</span>`;
        attachTooltip(sBlock, () => `
          <strong>換線作業 (Setup)</strong><br/>
          切換至產品：${escapeHtml(item.product)}<br/>
          區間：${item.setup_start}m → ${item.start_time}m (${item.setup_time}m)
        `);
        track.appendChild(sBlock);
      }

      const lBlock = document.createElement("div");
      const isDimmed = selectedProduct && selectedProduct !== item.product;
      lBlock.className = `gantt-block${isDimmed ? " dimmed" : ""}`;
      lBlock.style.left = `${(item.start_time / scaleMax) * 100}%`;
      lBlock.style.width = `${(item.proc_time / scaleMax) * 100}%`;
      lBlock.style.background = getProductColor(item.product);
      const urgentMark = item.weight >= 2.5 ? "⚡" : "";
      lBlock.innerHTML = `
        <span class="gantt-block-title">${urgentMark}${escapeHtml(item.lot_name)} (${escapeHtml(item.product)})</span>
        <span class="gantt-block-sub">${item.start_time}→${item.end_time}m · w=${item.weight}</span>
      `;
      lBlock.addEventListener("click", () => {
        selectedProduct = selectedProduct === item.product ? null : item.product;
        renderLegend(lastResult.machines);
        renderGantt(lastResult.machines, lastResult.summary.makespan);
      });
      attachTooltip(lBlock, () => `
        <strong>${escapeHtml(item.lot_name)}</strong> (${escapeHtml(item.product)})<br/>
        機台：${escapeHtml(machine.machine_label)} · 槽位 #${item.slot + 1}<br/>
        加工時間：${item.proc_time} 分鐘<br/>
        急單權重：${item.weight}<br/>
        時間區間：${item.start_time}m → ${item.end_time}m<br/>
        加權完工成本：${item.weighted_completion}
      `);
      track.appendChild(lBlock);
    });

    row.appendChild(track);
    wrapper.appendChild(row);
  });

  GANTT_CONTAINER.innerHTML = "";
  GANTT_CONTAINER.appendChild(wrapper);
}

function attachTooltip(el, htmlBuilder) {
  el.addEventListener("mouseenter", (e) => {
    TOOLTIP.innerHTML = htmlBuilder();
    TOOLTIP.hidden = false;
    moveTooltip(e);
  });
  el.addEventListener("mousemove", moveTooltip);
  el.addEventListener("mouseleave", () => {
    TOOLTIP.hidden = true;
  });
}

function moveTooltip(e) {
  const pad = 14;
  let left = e.clientX + pad;
  let top = e.clientY + pad;
  if (left + 270 > window.innerWidth) left = e.clientX - 270;
  if (top + 140 > window.innerHeight) top = e.clientY - 140;
  TOOLTIP.style.left = `${left}px`;
  TOOLTIP.style.top = `${top}px`;
}

function renderMachineDetails(machines) {
  MACHINE_DETAILS_GRID.innerHTML = "";
  machines.forEach((m) => {
    const card = document.createElement("div");
    card.className = "machine-card";
    const itemsHtml = m.items.length
      ? m.items
          .map(
            (it) => `
          <div class="seq-item">
            <div class="seq-left">
              <span class="prod-pill" style="background:${getProductColor(it.product)}">${escapeHtml(it.product)}</span>
              <div>
                <strong>${escapeHtml(it.lot_name)}</strong>
                <div style="font-size:11.5px;color:#64748b;">權重 ${it.weight} · 工時 ${it.proc_time}m</div>
              </div>
              ${it.is_changeover ? `<span class="setup-tag">換線 +${it.setup_time}m</span>` : ""}
            </div>
            <div class="seq-right">
              <strong>${it.start_time}m → ${it.end_time}m</strong>
              <span>Slot #${it.slot + 1}</span>
            </div>
          </div>`
          )
          .join("")
      : `<div class="hint-text">此機台未分配任何 Lot</div>`;

    card.innerHTML = `
      <div class="machine-card-head">
        <h3>${escapeHtml(m.machine_label)}（完工：${m.completion_time} 分鐘）</h3>
        <span class="util-pill">加工佔比 ${m.utilization_pct}%</span>
      </div>
      <div class="seq-list">${itemsHtml}</div>
    `;
    MACHINE_DETAILS_GRID.appendChild(card);
  });
}

EXPORT_CSV_BTN.addEventListener("click", () => {
  if (!lastResult) return;
  const rows = [
    ["機台", "槽位", "Lot名稱", "產品型號", "加工時間(m)", "權重", "換線時間(m)", "開始時間(m)", "結束時間(m)", "加權完工成本"],
  ];
  lastResult.machines.forEach((m) => {
    m.items.forEach((it) => {
      rows.push([
        m.machine_label,
        it.slot + 1,
        it.lot_name,
        it.product,
        it.proc_time,
        it.weight,
        it.setup_time,
        it.start_time,
        it.end_time,
        it.weighted_completion,
      ]);
    });
  });
  const csv = "\uFEFF" + rows.map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "parallel_machine_schedule.csv";
  a.click();
  URL.revokeObjectURL(url);
});

OBJECTIVE_MODE_SELECT.addEventListener("change", runOptimization);
RUN_BTN.addEventListener("click", runOptimization);

async function init() {
  PRESET_SELECT.innerHTML = PRESETS
    .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.label)}</option>`)
    .join("");
  loadPreset("default");
  await runOptimization();
}

init();
