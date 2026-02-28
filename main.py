"""해상교통안전진단 교통분석 플랫폼 - 메인 앱"""
from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.responses import RedirectResponse
from starlette.middleware.sessions import SessionMiddleware

from config import settings
from database.local_db import init_db, seed_ship_types, get_connection
from routers.auth import router as auth_router, get_current_user, create_default_user
from routers.project import router as project_router
from routers.data import router as data_router
from routers.analysis import router as analysis_router
from routers.report import router as report_router

app = FastAPI(title="해상교통안전진단 교통분석 플랫폼")

# 세션 미들웨어
app.add_middleware(SessionMiddleware, secret_key=settings.SECRET_KEY)

# 정적 파일
app.mount("/static", StaticFiles(directory="static"), name="static")

# 템플릿
templates = Jinja2Templates(directory="templates")

# 라우터 등록
app.include_router(auth_router)
app.include_router(project_router)
app.include_router(data_router)
app.include_router(analysis_router)
app.include_router(report_router)


@app.on_event("startup")
async def startup():
    """앱 시작 시 DB 초기화"""
    init_db()
    seed_ship_types()
    create_default_user()
    print("=" * 50)
    print("해상교통안전진단 교통분석 플랫폼 시작")
    print(f"http://localhost:{settings.APP_PORT}")
    print("기본 계정: admin / admin")
    print("=" * 50)


@app.get("/")
async def home(request: Request):
    """홈 - 프로젝트 목록"""
    user = get_current_user(request)
    if not user:
        return RedirectResponse(url="/login", status_code=302)

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM projects ORDER BY created_at DESC")
    projects = [dict(row) for row in cursor.fetchall()]
    conn.close()

    return templates.TemplateResponse("home.html", {
        "request": request,
        "user": user,
        "projects": projects
    })


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host=settings.APP_HOST, port=settings.APP_PORT, reload=True, reload_dirs=["."])
