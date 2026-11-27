import loadHighs from "./vendor/highs.mjs";

let highsPromise = null;

async function getHighs() {
  if (!highsPromise) {
    highsPromise = loadHighs({
      locateFile: (file) => new URL(`./vendor/${file}`, import.meta.url).href,
    });
  }
  return highsPromise;
}

function wrapTerms(terms, prefix = " ", maxLen = 180) {
  const lines = [];
  let current = prefix;
  for (const term of terms) {
    if (current.length + term.length + 1 > maxLen && current !== prefix) {
      lines.push(current);
      current = " " + term;
    } else {
      current += (current === prefix ? "" : " ") + term;
    }
  }
  if (current.trim().length > 0) {
    lines.push(current);
  }
  return lines.join("\n");
}

async function optimizeParallelMachineScheduling({
  processingTimes,
  weights,
  productTypes,
  numMachines,
  setupTime = 15.0,
  mode = "balanced",
  timeLimit = 8.0,
}) {
  const nLots = processingTimes.length;
  if (nLots === 0) {
    throw new Error("至少需要 1 個待加工 Lot。");
  }
  if (weights.length !== nLots || productTypes.length !== nLots) {
    throw new Error("processing_times、weights 與 product_types 長度必須一致。");
  }
  if (!Number.isInteger(numMachines) || numMachines < 1) {
    throw new Error("機台數量必須為大於等於 1 的整數。");
  }
  if (processingTimes.some((p) => !(p > 0))) {
    throw new Error("所有 Lot 的加工時間必須大於 0。");
  }
  if (weights.some((w) => w < 0 || Number.isNaN(w))) {
    throw new Error("所有 Lot 的權重不可為負數。");
  }
  if (setupTime < 0 || Number.isNaN(setupTime)) {
    throw new Error("換線時間不可為負數。");
  }

  const nPos = nLots;
  const xName = (m, p, i) => `x_${m}_${p}_${i}`;
  const sName = (m, p) => `s_${m}_${p}`;

  const objTerms = [];
  const binaryVars = [];

  for (let m = 0; m < numMachines; m++) {
    for (let p = 0; p < nPos; p++) {
      const posFactor = mode === "original" ? nPos - p : p + 1;
      for (let i = 0; i < nLots; i++) {
        const coeff =
          mode === "original"
            ? weights[i] * processingTimes[i] + posFactor * processingTimes[i] * 0.25
            : posFactor * weights[i] * processingTimes[i] * 0.5;
        const name = xName(m, p, i);
        binaryVars.push(name);
        const val = coeff === 0 ? 0 : Number(coeff.toFixed(6));
        objTerms.push(objTerms.length === 0 ? `${val} ${name}` : `+ ${val} ${name}`);
      }
    }
  }

  for (let m = 0; m < numMachines; m++) {
    for (let p = 0; p < nPos - 1; p++) {
      const name = sName(m, p);
      binaryVars.push(name);
      if (setupTime !== 0) {
        const val = Number(setupTime.toFixed(6));
        objTerms.push(objTerms.length === 0 ? `${val} ${name}` : `+ ${val} ${name}`);
      }
    }
  }

  const constraints = [];
  let cIdx = 0;

  for (let i = 0; i < nLots; i++) {
    const terms = [];
    for (let m = 0; m < numMachines; m++) {
      for (let p = 0; p < nPos; p++) {
        terms.push(terms.length === 0 ? xName(m, p, i) : `+ ${xName(m, p, i)}`);
      }
    }
    constraints.push(wrapTerms(terms, ` a_${cIdx++}:`) + " = 1");
  }

  for (let m = 0; m < numMachines; m++) {
    for (let p = 0; p < nPos; p++) {
      const terms = [];
      for (let i = 0; i < nLots; i++) {
        terms.push(terms.length === 0 ? xName(m, p, i) : `+ ${xName(m, p, i)}`);
      }
      constraints.push(wrapTerms(terms, ` b_${cIdx++}:`) + " <= 1");
    }
  }

  for (let m = 0; m < numMachines; m++) {
    for (let p = 0; p < nPos - 1; p++) {
      const terms = [];
      for (let i = 0; i < nLots; i++) {
        terms.push(terms.length === 0 ? xName(m, p, i) : `+ ${xName(m, p, i)}`);
        terms.push(`- ${xName(m, p + 1, i)}`);
      }
      constraints.push(wrapTerms(terms, ` c_${cIdx++}:`) + " >= 0");
    }
  }

  for (let m = 0; m < numMachines; m++) {
    for (let p = 0; p < nPos - 1; p++) {
      const sVar = sName(m, p);
      for (let i = 0; i < nLots; i++) {
        for (let j = 0; j < nLots; j++) {
          if (i !== j && productTypes[i] !== productTypes[j]) {
            constraints.push(
              ` d_${cIdx++}: ${xName(m, p, i)} + ${xName(m, p + 1, j)} - ${sVar} <= 1`
            );
          }
        }
      }
    }
  }

  const lpProblem = [
    "Minimize",
    wrapTerms(objTerms, " obj:"),
    "Subject To",
    ...constraints,
    "Binaries",
    wrapTerms(binaryVars, " "),
    "End",
  ].join("\n");

  const highs = await getHighs();
  const t0 = performance.now();
  const res = highs.solve(lpProblem, {
    time_limit: timeLimit,
    output_flag: false,
  });
  const solveTimeMs = performance.now() - t0;

  const hasPrimal =
    res &&
    res.Columns &&
    (res.Status === "Optimal" ||
      (res.Status === "Time limit reached" &&
        Object.keys(res.Columns).length > 0));

  if (!hasPrimal) {
    throw new Error(`最佳化求解失敗：${res ? res.Status : "Unknown"}`);
  }

  const schedule = {};
  for (let m = 0; m < numMachines; m++) {
    schedule[m] = [];
    for (let p = 0; p < nPos; p++) {
      for (let i = 0; i < nLots; i++) {
        const col = res.Columns[xName(m, p, i)];
        if (col && Math.round(col.Primal) === 1) {
          schedule[m].push({
            lot_index: i,
            product: productTypes[i],
            proc_time: Number(processingTimes[i]),
            weight: Number(weights[i]),
          });
        }
      }
    }
  }

  const solverMeta = {
    objective_value:
      typeof res.ObjectiveValue === "number" ? res.ObjectiveValue : null,
    solve_time_ms: Number(solveTimeMs.toFixed(2)),
    optimal: res.Status === "Optimal",
    status_message: res.Status,
    num_variables: binaryVars.length,
    num_constraints: constraints.length,
  };

  return { schedule, solverMeta };
}

async function solveAndBuildTimeline({
  lots,
  numMachines,
  setupTime = 15.0,
  mode = "balanced",
}) {
  if (!Array.isArray(lots) || lots.length === 0) {
    throw new Error("至少需要 1 個待加工 Lot。");
  }
  if (lots.length > 20) {
    throw new Error("目前網頁版最多支援 20 筆 Lot。");
  }

  const processingTimes = lots.map((l) => Number(l.proc_time));
  const weights = lots.map((l) => Number(l.weight));
  const productTypes = lots.map((l) => String(l.product || "").trim());
  const lotNames = lots.map((l, idx) =>
    String(l.name || `Lot ${idx}`).trim()
  );

  if (productTypes.some((p) => !p)) {
    throw new Error("每個 Lot 都必須填寫產品型號。");
  }

  const { schedule, solverMeta } = await optimizeParallelMachineScheduling({
    processingTimes,
    weights,
    productTypes,
    numMachines,
    setupTime,
    mode,
  });

  const machinesOut = [];
  let makespan = 0;
  let totalChangeovers = 0;
  let totalSetupTime = 0;
  let totalProcTime = 0;
  let totalWeightedCompletion = 0;

  for (let mId = 0; mId < numMachines; mId++) {
    let currentTime = 0;
    let prevProd = null;
    let machineProc = 0;
    let machineSetup = 0;
    let machineChangeovers = 0;
    const timelineItems = [];

    for (let slotIdx = 0; slotIdx < schedule[mId].length; slotIdx++) {
      const item = schedule[mId][slotIdx];
      const idx = item.lot_index;
      const isChangeover = prevProd !== null && prevProd !== item.product;
      const setup = isChangeover ? Number(setupTime) : 0;

      if (isChangeover) {
        machineChangeovers += 1;
        machineSetup += setup;
      }

      const setupStart = currentTime;
      const startT = currentTime + setup;
      const endT = startT + item.proc_time;
      const weightedC = item.weight * endT;

      machineProc += item.proc_time;
      totalWeightedCompletion += weightedC;

      timelineItems.push({
        slot: slotIdx,
        lot_index: idx,
        lot_name: lotNames[idx],
        product: item.product,
        proc_time: item.proc_time,
        weight: item.weight,
        is_changeover: isChangeover,
        setup_time: setup,
        setup_start: Number(setupStart.toFixed(2)),
        start_time: Number(startT.toFixed(2)),
        end_time: Number(endT.toFixed(2)),
        weighted_completion: Number(weightedC.toFixed(2)),
      });

      currentTime = endT;
      prevProd = item.product;
    }

    makespan = Math.max(makespan, currentTime);
    totalChangeovers += machineChangeovers;
    totalSetupTime += machineSetup;
    totalProcTime += machineProc;
    const utilization = currentTime > 0 ? (machineProc / currentTime) * 100 : 0;

    machinesOut.push({
      machine_id: mId,
      machine_label: `機台 #${mId + 1}`,
      completion_time: Number(currentTime.toFixed(2)),
      total_proc_time: Number(machineProc.toFixed(2)),
      total_setup_time: Number(machineSetup.toFixed(2)),
      changeover_count: machineChangeovers,
      utilization_pct: Number(utilization.toFixed(1)),
      items: timelineItems,
    });
  }

  return {
    machines: machinesOut,
    summary: {
      makespan: Number(makespan.toFixed(2)),
      total_lots: lots.length,
      num_machines: numMachines,
      setup_time_per_changeover: Number(setupTime),
      total_changeovers: totalChangeovers,
      total_setup_time: Number(totalSetupTime.toFixed(2)),
      total_proc_time: Number(totalProcTime.toFixed(2)),
      total_weighted_completion: Number(totalWeightedCompletion.toFixed(2)),
      ...solverMeta,
    },
  };
}

self.onmessage = async (event) => {
  const { id, payload } = event.data;
  try {
    const data = await solveAndBuildTimeline({
      lots: payload.lots,
      numMachines: payload.num_machines,
      setupTime: payload.setup_time,
      mode: payload.mode,
    });
    self.postMessage({ id, ok: true, data });
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
