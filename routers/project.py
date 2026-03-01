import os
import uuid
import shutil
from fastapi import APIRouter, Request, Form, UploadFile, File
from fastapi.responses import RedirectResponse, JSONResponse
from fastapi.templating import Jinja2Templates
from database.local_db import get_connection
from routers.auth import get_current_user
from services.ais_service import load_ais_data_for_project, get_project_stats

UPLOAD_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "static", "uploads")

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
    max_lon: float = Form(...),
    resample_minutes: int = Form(5)
):
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/login", status_code=302)

    # 유효 범위 제한
    resample_minutes = max(1, min(30, resample_minutes))

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO projects (name, description, start_date, end_date,
                              min_lat, max_lat, min_lon, max_lon, resample_minutes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (name, description, start_date, end_date, min_lat, max_lat, min_lon, max_lon,
          resample_minutes, user["id"]))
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


@router.post("/{project_id}/image-overlay")
async def upload_image_overlay(
    request: Request,
    project_id: int,
    file: UploadFile = File(...),
    name: str = Form(""),
    min_lat: float = Form(...),
    max_lat: float = Form(...),
    min_lon: float = Form(...),
    max_lon: float = Form(...)
):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    # 파일 저장
    project_dir = os.path.join(UPLOAD_DIR, str(project_id))
    os.makedirs(project_dir, exist_ok=True)

    ext = os.path.splitext(file.filename)[1] or ".png"
    saved_name = f"{uuid.uuid4().hex}{ext}"
    file_path = os.path.join(project_dir, saved_name)

    with open(file_path, "wb") as f:
        content = await file.read()
        f.write(content)

    overlay_name = name or file.filename
    url_path = f"/static/uploads/{project_id}/{saved_name}"

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO image_overlays (project_id, name, file_path, min_lat, max_lat, min_lon, max_lon)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    """, (project_id, overlay_name, url_path, min_lat, max_lat, min_lon, max_lon))
    overlay_id = cursor.lastrowid
    conn.commit()
    conn.close()

    return JSONResponse({
        "id": overlay_id,
        "name": overlay_name,
        "url": url_path,
        "min_lat": min_lat, "max_lat": max_lat,
        "min_lon": min_lon, "max_lon": max_lon,
        "opacity": 0.7, "visible": 1
    })


@router.get("/{project_id}/image-overlays")
async def list_image_overlays(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT id, name, file_path, min_lat, max_lat, min_lon, max_lon, opacity, visible
        FROM image_overlays WHERE project_id = ? ORDER BY created_at
    """, (project_id,))
    overlays = [dict(row) for row in cursor.fetchall()]
    conn.close()

    for ov in overlays:
        ov["url"] = ov.pop("file_path")

    return JSONResponse(overlays)


@router.delete("/{project_id}/image-overlay/{overlay_id}")
async def delete_image_overlay(request: Request, project_id: int, overlay_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT file_path FROM image_overlays WHERE id = ? AND project_id = ?", (overlay_id, project_id))
    row = cursor.fetchone()
    if row:
        # 파일 삭제
        real_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), row["file_path"].lstrip("/"))
        if os.path.exists(real_path):
            os.remove(real_path)
        cursor.execute("DELETE FROM image_overlays WHERE id = ?", (overlay_id,))
        conn.commit()
    conn.close()

    return JSONResponse({"success": True})


@router.patch("/{project_id}/image-overlay/{overlay_id}")
async def update_image_overlay(request: Request, project_id: int, overlay_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    body = await request.json()
    conn = get_connection()
    cursor = conn.cursor()

    if "opacity" in body:
        cursor.execute("UPDATE image_overlays SET opacity = ? WHERE id = ? AND project_id = ?",
                       (body["opacity"], overlay_id, project_id))
    if "visible" in body:
        cursor.execute("UPDATE image_overlays SET visible = ? WHERE id = ? AND project_id = ?",
                       (1 if body["visible"] else 0, overlay_id, project_id))
    if "min_lat" in body and "max_lat" in body and "min_lon" in body and "max_lon" in body:
        cursor.execute("""UPDATE image_overlays
                          SET min_lat = ?, max_lat = ?, min_lon = ?, max_lon = ?
                          WHERE id = ? AND project_id = ?""",
                       (body["min_lat"], body["max_lat"], body["min_lon"], body["max_lon"],
                        overlay_id, project_id))

    conn.commit()
    conn.close()
    return JSONResponse({"success": True})


@router.delete("/{project_id}")
async def delete_project(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    # 이미지 파일 정리
    project_dir = os.path.join(UPLOAD_DIR, str(project_id))
    if os.path.exists(project_dir):
        shutil.rmtree(project_dir)

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM image_overlays WHERE project_id = ?", (project_id,))
    cursor.execute("DELETE FROM gate_crossings WHERE project_id = ?", (project_id,))
    cursor.execute("DELETE FROM gate_lines WHERE project_id = ?", (project_id,))
    cursor.execute("DELETE FROM ais_data WHERE project_id = ?", (project_id,))
    cursor.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    conn.commit()
    conn.close()

    return JSONResponse({"success": True})
