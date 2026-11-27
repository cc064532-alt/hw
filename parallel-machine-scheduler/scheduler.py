import time
from typing import Any

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import lil_matrix


def optimize_parallel_machine_scheduling(
    processing_times: list[float],
    weights: list[float],
    product_types: list[str],
    num_machines: int,
    setup_time: float = 15.0,
    time_limit: float = 15.0,
) -> tuple[dict[int, list[dict[str, Any]]], dict[str, Any]]:
    """
    平行機台批次指派與順序優化（簡化 MILP 模型）：
    - 每個 Lot 恰指派給 1 台機台，且在該機台佔據 1 個槽位（position）
    - 若同一機台相鄰槽位產品不同，增加 setup_time 懲罰
    - 目標：最小化加權完工時間近似成本 + 換線時間成本
    """
    n_lots = len(processing_times)
    if n_lots == 0:
        raise ValueError("至少需要 1 個待加工 Lot。")
    if len(weights) != n_lots or len(product_types) != n_lots:
        raise ValueError("processing_times、weights 與 product_types 長度必須一致。")
    if num_machines < 1:
        raise ValueError("機台數量必須大於等於 1。")
    if any(p <= 0 for p in processing_times):
        raise ValueError("所有 Lot 的加工時間必須大於 0。")
    if any(w < 0 for w in weights):
        raise ValueError("所有 Lot 的權重不可為負數。")
    if setup_time < 0:
        raise ValueError("換線時間不可為負數。")

    n_pos = n_lots  # 每台機台最多可排 n_lots 個槽位

    def x_idx(m: int, p: int, i: int) -> int:
        return ((m * n_pos + p) * n_lots) + i

    x_total = num_machines * n_pos * n_lots
    s_start = x_total
    s_total = num_machines * max(0, n_pos - 1)
    total_vars = x_total + s_total

    c = np.zeros(total_vars)

    # 1. 設定 x[m, p, i] 的目標係數
    for m in range(num_machines):
        for p in range(n_pos):
            pos_factor = n_pos - p
            for i in range(n_lots):
                c[x_idx(m, p, i)] = (
                    weights[i] * processing_times[i]
                    + pos_factor * processing_times[i] * 0.25
                )

    # 2. 設定換線變數 s[m, p] 的目標係數
    if s_total > 0:
        c[s_start:total_vars] = setup_time

    # 計算總約束列數並以稀疏矩陣建構，提升多 Lot 時的建模效能
    n_diff_pairs = sum(
        1
        for i in range(n_lots)
        for j in range(n_lots)
        if i != j and product_types[i] != product_types[j]
    )
    n_rows = (
        n_lots  # 約束 A
        + num_machines * n_pos  # 約束 B
        + num_machines * max(0, n_pos - 1)  # 約束 C
        + num_machines * max(0, n_pos - 1) * n_diff_pairs  # 約束 D
    )

    A = lil_matrix((n_rows, total_vars), dtype=float)
    lbs = np.empty(n_rows, dtype=float)
    ubs = np.empty(n_rows, dtype=float)
    row_idx = 0

    # 約束 A：每個 Lot i 必須且只能被排程一次
    for i in range(n_lots):
        for m in range(num_machines):
            for p in range(n_pos):
                A[row_idx, x_idx(m, p, i)] = 1.0
        lbs[row_idx] = 1.0
        ubs[row_idx] = 1.0
        row_idx += 1

    # 約束 B：每台機台 m 的每個槽位 p 最多只能放 1 個 Lot
    for m in range(num_machines):
        for p in range(n_pos):
            for i in range(n_lots):
                A[row_idx, x_idx(m, p, i)] = 1.0
            lbs[row_idx] = 0.0
            ubs[row_idx] = 1.0
            row_idx += 1

    # 約束 C：緊湊槽位約束（槽位 p+1 若有 Lot，槽位 p 也必須有 Lot，避免空洞）
    for m in range(num_machines):
        for p in range(n_pos - 1):
            for i in range(n_lots):
                A[row_idx, x_idx(m, p, i)] = 1.0
                A[row_idx, x_idx(m, p + 1, i)] = -1.0
            lbs[row_idx] = 0.0
            ubs[row_idx] = np.inf
            row_idx += 1

    # 約束 D：換線偵測約束
    for m in range(num_machines):
        for p in range(n_pos - 1):
            s_i = s_start + m * (n_pos - 1) + p
            for i in range(n_lots):
                for j in range(n_lots):
                    if i != j and product_types[i] != product_types[j]:
                        A[row_idx, x_idx(m, p, i)] = 1.0
                        A[row_idx, x_idx(m, p + 1, j)] = 1.0
                        A[row_idx, s_i] = -1.0
                        lbs[row_idx] = -np.inf
                        ubs[row_idx] = 1.0
                        row_idx += 1

    constraints = LinearConstraint(A.tocsc(), lbs, ubs)
    integrality = np.ones(total_vars)
    bounds = Bounds(np.zeros(total_vars), np.ones(total_vars))

    t0 = time.perf_counter()
    res = milp(
        c=c,
        integrality=integrality,
        bounds=bounds,
        constraints=constraints,
        options={"time_limit": time_limit},
    )
    solve_time_ms = (time.perf_counter() - t0) * 1000.0

    if res.x is None or (not res.success and res.status != 1):
        raise RuntimeError(f"最佳化求解失敗：{res.message}")

    sol = np.round(res.x).astype(int)
    schedule: dict[int, list[dict[str, Any]]] = {m: [] for m in range(num_machines)}

    for m in range(num_machines):
        for p in range(n_pos):
            for i in range(n_lots):
                if sol[x_idx(m, p, i)] == 1:
                    schedule[m].append(
                        {
                            "lot_index": i,
                            "product": product_types[i],
                            "proc_time": float(processing_times[i]),
                            "weight": float(weights[i]),
                        }
                    )

    solver_meta = {
        "objective_value": float(res.fun) if res.fun is not None else None,
        "solve_time_ms": round(solve_time_ms, 2),
        "optimal": bool(res.success),
        "status_message": str(res.message),
        "num_variables": total_vars,
        "num_constraints": n_rows,
    }
    return schedule, solver_meta


def solve_and_build_timeline(
    lots: list[dict[str, Any]],
    num_machines: int,
    setup_time: float = 15.0,
) -> dict[str, Any]:
    """執行排程最佳化並計算每台機台的甘特圖時間軸與 KPI 指標。"""
    processing_times = [float(lot["proc_time"]) for lot in lots]
    weights = [float(lot["weight"]) for lot in lots]
    product_types = [str(lot["product"]).strip() for lot in lots]
    lot_names = [
        str(lot.get("name") or f"Lot {idx}").strip() for idx, lot in enumerate(lots)
    ]

    if any(not p for p in product_types):
        raise ValueError("每個 Lot 都必須填寫產品型號。")

    schedule, solver_meta = optimize_parallel_machine_scheduling(
        processing_times=processing_times,
        weights=weights,
        product_types=product_types,
        num_machines=num_machines,
        setup_time=setup_time,
    )

    machines_out = []
    makespan = 0.0
    total_changeovers = 0
    total_setup_time = 0.0
    total_proc_time = 0.0
    total_weighted_completion = 0.0

    for m_id in range(num_machines):
        current_time = 0.0
        prev_prod: str | None = None
        machine_proc = 0.0
        machine_setup = 0.0
        machine_changeovers = 0
        timeline_items = []

        for slot_idx, item in enumerate(schedule[m_id]):
            idx = item["lot_index"]
            is_changeover = prev_prod is not None and prev_prod != item["product"]
            setup = float(setup_time) if is_changeover else 0.0
            if is_changeover:
                machine_changeovers += 1
                machine_setup += setup

            setup_start = current_time
            start_t = current_time + setup
            end_t = start_t + item["proc_time"]
            weighted_c = item["weight"] * end_t

            machine_proc += item["proc_time"]
            total_weighted_completion += weighted_c

            timeline_items.append(
                {
                    "slot": slot_idx,
                    "lot_index": idx,
                    "lot_name": lot_names[idx],
                    "product": item["product"],
                    "proc_time": item["proc_time"],
                    "weight": item["weight"],
                    "is_changeover": is_changeover,
                    "setup_time": setup,
                    "setup_start": setup_start,
                    "start_time": start_t,
                    "end_time": end_t,
                    "weighted_completion": round(weighted_c, 2),
                }
            )
            current_time = end_t
            prev_prod = item["product"]

        makespan = max(makespan, current_time)
        total_changeovers += machine_changeovers
        total_setup_time += machine_setup
        total_proc_time += machine_proc
        utilization = (machine_proc / current_time * 100.0) if current_time > 0 else 0.0

        machines_out.append(
            {
                "machine_id": m_id,
                "machine_label": f"機台 #{m_id + 1}",
                "completion_time": round(current_time, 2),
                "total_proc_time": round(machine_proc, 2),
                "total_setup_time": round(machine_setup, 2),
                "changeover_count": machine_changeovers,
                "utilization_pct": round(utilization, 1),
                "items": timeline_items,
            }
        )

    return {
        "machines": machines_out,
        "summary": {
            "makespan": round(makespan, 2),
            "total_lots": len(lots),
            "num_machines": num_machines,
            "setup_time_per_changeover": float(setup_time),
            "total_changeovers": total_changeovers,
            "total_setup_time": round(total_setup_time, 2),
            "total_proc_time": round(total_proc_time, 2),
            "total_weighted_completion": round(total_weighted_completion, 2),
            **solver_meta,
        },
    }
