from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from routers.auth import get_current_user
from services.gate_analysis import (
    create_gate_line, get_gate_lines, delete_gate_line,
    analyze_gate_crossings, get_gate_crossing_stats
)

router = APIRouter(prefix="/api/analysis")


class GateLineCreate(BaseModel):
    project_id: int
    name: str
    start_lat: float
    start_lon: float
    end_lat: float
    end_lon: float


@router.post("/gate-line")
async def create_gate(request: Request, data: GateLineCreate):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    gate_id = create_gate_line(
        data.project_id, data.name,
        data.start_lat, data.start_lon,
        data.end_lat, data.end_lon
    )

    # 생성 후 바로 분석 실행
    result = analyze_gate_crossings(gate_id)
    return JSONResponse({"gate_id": gate_id, "analysis": result})


@router.get("/gate-lines/{project_id}")
async def list_gate_lines(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    gates = get_gate_lines(project_id)
    # 각 게이트라인의 통계도 함께 반환
    for gate in gates:
        gate["stats"] = get_gate_crossing_stats(gate["id"])
    return JSONResponse({"gate_lines": gates})


@router.delete("/gate-line/{gate_id}")
async def remove_gate_line(request: Request, gate_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    delete_gate_line(gate_id)
    return JSONResponse({"success": True})


@router.post("/gate-line/{gate_id}/analyze")
async def reanalyze_gate(request: Request, gate_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    result = analyze_gate_crossings(gate_id)
    return JSONResponse(result)
