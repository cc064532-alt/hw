const assert = require("node:assert/strict");
const { optimizeParallelMachineScheduling, solveAndBuildTimeline } = require("./scheduler");
const { PRESETS } = require("./server");

async function runTests() {
  // 1. 驗證與原始 Python 範例完全相同的 8 Lot / 2 機台輸入
  const procTimes = [40, 30, 50, 25, 45, 35, 20, 30];
  const hotWeights = [3.0, 1.0, 2.5, 1.0, 1.5, 2.0, 1.0, 1.2];
  const products = ["PKG-A", "PKG-B", "PKG-A", "PKG-C", "PKG-B", "PKG-A", "PKG-C", "PKG-B"];

  const { schedule, solverMeta } = await optimizeParallelMachineScheduling({
    processingTimes: procTimes,
    weights: hotWeights,
    productTypes: products,
    numMachines: 2,
    setupTime: 15.0,
  });

  assert.equal(solverMeta.optimal, true, "Default 8-lot instance should solve to Optimal");
  const assigned = Object.values(schedule)
    .flat()
    .map((item) => item.lot_index)
    .sort((a, b) => a - b);
  assert.deepEqual(assigned, [0, 1, 2, 3, 4, 5, 6, 7]);

  // 2. 驗證所有 Preset 皆能正確求解與建構時間軸
  for (const preset of PRESETS) {
    const res = await solveAndBuildTimeline({
      lots: preset.lots,
      numMachines: preset.num_machines,
      setupTime: preset.setup_time,
    });
    assert.equal(res.summary.total_lots, preset.lots.length);
    assert.equal(res.machines.length, preset.num_machines);
    assert.ok(res.summary.makespan > 0);
    console.log(
      `Preset "${preset.id}" OK | makespan=${res.summary.makespan}m | changeovers=${res.summary.total_changeovers} | solve=${res.summary.solve_time_ms}ms | status=${res.summary.status_message}`
    );
  }

  console.log("All scheduler tests passed!");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
