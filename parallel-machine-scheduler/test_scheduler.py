from fastapi.testclient import TestClient

from app import PRESETS, app
from scheduler import optimize_parallel_machine_scheduling


def test_default_example_matches_constraints():
    proc_times = [40, 30, 50, 25, 45, 35, 20, 30]
    hot_weights = [3.0, 1.0, 2.5, 1.0, 1.5, 2.0, 1.0, 1.2]
    products = ["PKG-A", "PKG-B", "PKG-A", "PKG-C", "PKG-B", "PKG-A", "PKG-C", "PKG-B"]

    schedule, meta = optimize_parallel_machine_scheduling(
        processing_times=proc_times,
        weights=hot_weights,
        product_types=products,
        num_machines=2,
        setup_time=15.0,
    )

    assert meta["optimal"] is True
    assigned = [item["lot_index"] for items in schedule.values() for item in items]
    assert sorted(assigned) == list(range(8))


def test_api_presets_and_optimize():
    client = TestClient(app)

    presets_resp = client.get("/api/presets")
    assert presets_resp.status_code == 200
    presets = presets_resp.json()["presets"]
    assert len(presets) >= 1

    default_req = {
        "num_machines": PRESETS["default"]["num_machines"],
        "setup_time": PRESETS["default"]["setup_time"],
        "lots": PRESETS["default"]["lots"],
    }
    opt_resp = client.post("/api/optimize", json=default_req)
    assert opt_resp.status_code == 200
    data = opt_resp.json()
    assert data["summary"]["total_lots"] == 8
    assert data["summary"]["num_machines"] == 2
    assert len(data["machines"]) == 2
    assert data["summary"]["makespan"] > 0


if __name__ == "__main__":
    test_default_example_matches_constraints()
    test_api_presets_and_optimize()
    print("All tests passed!")
