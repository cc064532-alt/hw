from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from scheduler import solve_and_build_timeline

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(
    title="平行機台批次排程優化系統 (MILP)",
    description="基於 SciPy MILP 的平行機台批次指派與換線順序優化網站",
    version="1.0.0",
)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class LotInput(BaseModel):
    name: str = Field(..., min_length=1, max_length=40)
    product: str = Field(..., min_length=1, max_length=40)
    proc_time: float = Field(..., gt=0)
    weight: float = Field(..., ge=0)


class OptimizeRequest(BaseModel):
    num_machines: int = Field(..., ge=1, le=12)
    setup_time: float = Field(..., ge=0)
    lots: list[LotInput] = Field(..., min_length=1, max_length=20)


PRESETS: dict[str, dict[str, Any]] = {
    "default": {
        "id": "default",
        "label": "預設範例：8 Lot / 2 機台（封測測試站）",
        "num_machines": 2,
        "setup_time": 15.0,
        "lots": [
            {"name": "Lot 0", "product": "PKG-A", "proc_time": 40, "weight": 3.0},
            {"name": "Lot 1", "product": "PKG-B", "proc_time": 30, "weight": 1.0},
            {"name": "Lot 2", "product": "PKG-A", "proc_time": 50, "weight": 2.5},
            {"name": "Lot 3", "product": "PKG-C", "proc_time": 25, "weight": 1.0},
            {"name": "Lot 4", "product": "PKG-B", "proc_time": 45, "weight": 1.5},
            {"name": "Lot 5", "product": "PKG-A", "proc_time": 35, "weight": 2.0},
            {"name": "Lot 6", "product": "PKG-C", "proc_time": 20, "weight": 1.0},
            {"name": "Lot 7", "product": "PKG-B", "proc_time": 30, "weight": 1.2},
        ],
    },
    "rush_orders": {
        "id": "rush_orders",
        "label": "急單混線：10 Lot / 3 機台",
        "num_machines": 3,
        "setup_time": 20.0,
        "lots": [
            {"name": "HOT-01", "product": "QFN-48", "proc_time": 35, "weight": 5.0},
            {"name": "STD-02", "product": "BGA-144", "proc_time": 45, "weight": 1.0},
            {"name": "HOT-03", "product": "BGA-144", "proc_time": 30, "weight": 4.2},
            {"name": "STD-04", "product": "QFN-48", "proc_time": 25, "weight": 1.2},
            {"name": "STD-05", "product": "WLCSP", "proc_time": 50, "weight": 1.5},
            {"name": "HOT-06", "product": "WLCSP", "proc_time": 20, "weight": 4.5},
            {"name": "STD-07", "product": "QFN-48", "proc_time": 40, "weight": 1.0},
            {"name": "STD-08", "product": "BGA-144", "proc_time": 35, "weight": 1.8},
            {"name": "EXP-09", "product": "QFN-48", "proc_time": 28, "weight": 3.2},
            {"name": "STD-10", "product": "WLCSP", "proc_time": 32, "weight": 1.1},
        ],
    },
    "high_mix": {
        "id": "high_mix",
        "label": "高混合度產線：12 Lot / 4 機台",
        "num_machines": 4,
        "setup_time": 12.0,
        "lots": [
            {"name": "WAF-01", "product": "PKG-A", "proc_time": 30, "weight": 2.5},
            {"name": "WAF-02", "product": "PKG-B", "proc_time": 42, "weight": 1.4},
            {"name": "WAF-03", "product": "PKG-C", "proc_time": 25, "weight": 3.0},
            {"name": "WAF-04", "product": "PKG-D", "proc_time": 38, "weight": 1.2},
            {"name": "WAF-05", "product": "PKG-A", "proc_time": 22, "weight": 2.8},
            {"name": "WAF-06", "product": "PKG-B", "proc_time": 36, "weight": 1.8},
            {"name": "WAF-07", "product": "PKG-C", "proc_time": 44, "weight": 1.0},
            {"name": "WAF-08", "product": "PKG-D", "proc_time": 28, "weight": 2.2},
            {"name": "WAF-09", "product": "PKG-A", "proc_time": 35, "weight": 1.6},
            {"name": "WAF-10", "product": "PKG-C", "proc_time": 18, "weight": 3.5},
            {"name": "WAF-11", "product": "PKG-D", "proc_time": 30, "weight": 1.1},
            {"name": "WAF-12", "product": "PKG-B", "proc_time": 26, "weight": 2.0},
        ],
    },
}


@app.get("/")
async def index() -> FileResponse:
    return FileResponse(str(STATIC_DIR / "index.html"))


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/presets")
async def get_presets() -> dict[str, Any]:
    return {"presets": list(PRESETS.values())}


@app.post("/api/optimize")
async def optimize(req: OptimizeRequest) -> dict[str, Any]:
    try:
        lots_payload = [lot.model_dump() for lot in req.lots]
        return solve_and_build_timeline(
            lots=lots_payload,
            num_machines=req.num_machines,
            setup_time=req.setup_time,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
