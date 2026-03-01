from fastapi import APIRouter, Request, Query
from fastapi.responses import JSONResponse
from routers.auth import get_current_user
from services.ais_service import get_project_ais_data, get_project_ships, get_project_stats
from typing import Optional

router = APIRouter(prefix="/api/data")


@router.get("/{project_id}/tracks")
async def get_tracks(
    request: Request,
    project_id: int,
    ship_types: Optional[str] = Query(None, description="선종 필터 (콤마 구분)"),
    start_date: Optional[str] = Query(None, description="시작일 (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="종료일 (YYYY-MM-DD)"),
    min_length: Optional[float] = Query(None, description="최소 길이 (m)"),
    max_length: Optional[float] = Query(None, description="최대 길이 (m)")
):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    type_filter = ship_types.split(",") if ship_types else None
    data = get_project_ais_data(project_id, type_filter, start_date, end_date,
                                 min_length, max_length)

    # mmsi별로 그룹핑하여 항적 라인 데이터 생성
    tracks = {}
    for row in data:
        mmsi = row["mmsi"]
        if mmsi not in tracks:
            tracks[mmsi] = {
                "mmsi": mmsi,
                "ship_name": row.get("ship_name", ""),
                "category": row.get("category", "Unknown"),
                "category_kr": row.get("category_kr", "미분류"),
                "ship_length": row.get("ship_length"),
                "points": []
            }
        tracks[mmsi]["points"].append({
            "lat": row["latitude"],
            "lon": row["longitude"],
            "cog": row.get("cog"),
            "sog": row.get("sog"),
            "timestamp": row.get("timestamp")
        })

    return JSONResponse({"tracks": list(tracks.values())})


@router.get("/{project_id}/ships")
async def get_ships(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    ships = get_project_ships(project_id)
    return JSONResponse({"ships": ships})


@router.get("/{project_id}/stats")
async def get_stats(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    stats = get_project_stats(project_id)
    return JSONResponse(stats)
