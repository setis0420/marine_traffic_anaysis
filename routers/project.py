from fastapi import APIRouter, Request, Form
from fastapi.responses import RedirectResponse, JSONResponse
from fastapi.templating import Jinja2Templates
from database.local_db import get_connection
from routers.auth import get_current_user
from services.ais_service import load_ais_data_for_project, get_project_stats

router = APIRouter(prefix="/project")
templates = Jinja2Templates(directory="templates")


@router.get("/create")
async def create_page(request: Request):
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/login", status_code=302)
    return templates.TemplateResponse("project_create.html", {
        "request": request, "user": user
    })


@router.post("/create")
async def create_project(
    request: Request,
    name: str = Form(...),
    description: str = Form(""),
    start_date: str = Form(...),
    end_date: str = Form(...),
    min_lat: float = Form(...),
    max_lat: float = Form(...),
    min_lon: float = Form(...),
    max_lon: float = Form(...)
):
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/login", status_code=302)

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO projects (name, description, start_date, end_date,
                              min_lat, max_lat, min_lon, max_lon, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (name, description, start_date, end_date, min_lat, max_lat, min_lon, max_lon, user["id"]))
    project_id = cursor.lastrowid
    conn.commit()
    conn.close()

    # AIS 데이터 로드
    result = load_ais_data_for_project(project_id)

    return RedirectResponse(url=f"/project/{project_id}", status_code=302)


@router.get("/{project_id}")
async def project_detail(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/login", status_code=302)

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM projects WHERE id = ?", (project_id,))
    project = cursor.fetchone()
    conn.close()

    if not project:
        return RedirectResponse(url="/", status_code=302)

    project = dict(project)
    stats = get_project_stats(project_id)

    # 선종 카테고리 목록
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT DISTINCT category, category_kr FROM ship_types ORDER BY category")
    ship_categories = [dict(row) for row in cursor.fetchall()]
    conn.close()

    return templates.TemplateResponse("project_detail.html", {
        "request": request,
        "user": user,
        "project": project,
        "stats": stats,
        "ship_categories": ship_categories
    })


@router.get("/{project_id}/settings")
async def project_settings(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/login", status_code=302)

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM projects WHERE id = ?", (project_id,))
    project = cursor.fetchone()
    conn.close()

    if not project:
        return RedirectResponse(url="/", status_code=302)

    return templates.TemplateResponse("project_settings.html", {
        "request": request, "user": user, "project": dict(project)
    })


@router.post("/{project_id}/settings")
async def update_project_settings(
    request: Request,
    project_id: int,
    name: str = Form(...),
    description: str = Form(""),
    status: str = Form(...)
):
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/login", status_code=302)

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        UPDATE projects SET name = ?, description = ?, status = ?,
               updated_at = CURRENT_TIMESTAMP WHERE id = ?
    """, (name, description, status, project_id))
    conn.commit()
    conn.close()

    return RedirectResponse(url=f"/project/{project_id}/settings", status_code=302)


@router.post("/{project_id}/reload-data")
async def reload_data(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    result = load_ais_data_for_project(project_id)
    return JSONResponse(result)


@router.delete("/{project_id}")
async def delete_project(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM gate_crossings WHERE project_id = ?", (project_id,))
    cursor.execute("DELETE FROM gate_lines WHERE project_id = ?", (project_id,))
    cursor.execute("DELETE FROM ais_data WHERE project_id = ?", (project_id,))
    cursor.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    conn.commit()
    conn.close()

    return JSONResponse({"success": True})
