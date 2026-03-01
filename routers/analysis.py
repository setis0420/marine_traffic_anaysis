from fastapi import APIRouter, Request, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import List, Optional
from routers.auth import get_current_user
from services.gate_analysis import (
    create_gate_line, get_gate_lines, delete_gate_line,
    analyze_gate_crossings, get_gate_crossing_stats
)
from services.polygon_analysis import (
    create_analysis_polygon, get_analysis_polygons,
    delete_analysis_polygon, analyze_polygon_area
)

router = APIRouter(prefix="/api/analysis")


class GateLineCreate(BaseModel):
    project_id: int
    name: str
    start_lat: float
    start_lon: float
    end_lat: float
    end_lon: float


class CoordPoint(BaseModel):
    lat: float
    lon: float


class PolygonCreate(BaseModel):
    project_id: int
    name: str
    coordinates: List[CoordPoint]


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
async def list_gate_lines(request: Request, project_id: int,
                          ship_types: Optional[str] = Query(None),
                          segment_size: int = Query(100)):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    ship_types_list = [s.strip() for s in ship_types.split(",") if s.strip()] if ship_types else None

    gates = get_gate_lines(project_id)
    for gate in gates:
        gate["stats"] = get_gate_crossing_stats(gate["id"], ship_types=ship_types_list,
                                                 segment_size=segment_size)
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


# === 다각형 영역 분석 ===

@router.post("/polygon")
async def create_polygon(request: Request, data: PolygonCreate):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    coords = [{"lat": c.lat, "lon": c.lon} for c in data.coordinates]
    polygon_id = create_analysis_polygon(data.project_id, data.name, coords)

    # 생성 후 바로 분석 실행
    result = analyze_polygon_area(polygon_id)
    return JSONResponse({"polygon_id": polygon_id, "analysis": result})


@router.get("/polygons/{project_id}")
async def list_polygons(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    polygons = get_analysis_polygons(project_id)
    for poly in polygons:
        poly["stats"] = analyze_polygon_area(poly["id"])
    return JSONResponse({"polygons": polygons})


@router.delete("/polygon/{polygon_id}")
async def remove_polygon(request: Request, polygon_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    delete_analysis_polygon(polygon_id)
    return JSONResponse({"success": True})


@router.post("/polygon/{polygon_id}/analyze")
async def reanalyze_polygon(request: Request, polygon_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    result = analyze_polygon_area(polygon_id)
    return JSONResponse(result)
