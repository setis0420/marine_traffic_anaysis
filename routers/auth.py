import hashlib
import secrets
from fastapi import APIRouter, Request, Form, Depends
from fastapi.responses import RedirectResponse
from fastapi.templating import Jinja2Templates
from database.local_db import get_connection


def hash_password(password: str, salt: str = None) -> str:
    """SHA-256 기반 비밀번호 해싱"""
    if salt is None:
        salt = secrets.token_hex(16)
    hashed = hashlib.sha256(f"{salt}{password}".encode()).hexdigest()
    return f"{salt}${hashed}"


def verify_password(password: str, stored_hash: str) -> bool:
    """비밀번호 검증"""
    salt = stored_hash.split("$")[0]
    return hash_password(password, salt) == stored_hash

router = APIRouter()
templates = Jinja2Templates(directory="templates")


def get_current_user(request: Request):
    """세션에서 현재 사용자 정보 가져오기"""
    user_id = request.session.get("user_id")
    if not user_id:
        return None
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE id = ?", (user_id,))
    user = cursor.fetchone()
    conn.close()
    return dict(user) if user else None


def require_login(request: Request):
    """로그인 필수 의존성"""
    user = get_current_user(request)
    if not user:
        return None
    return user


def create_default_user():
    """기본 관리자 계정 생성"""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT COUNT(*) as cnt FROM users")
    if cursor.fetchone()["cnt"] == 0:
        password_hash = hash_password("admin")
        cursor.execute(
            "INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)",
            ("admin", password_hash, "관리자")
        )
        conn.commit()
    conn.close()


@router.get("/login")
async def login_page(request: Request):
    user = get_current_user(request)
    if user:
        return RedirectResponse(url="/", status_code=302)
    return templates.TemplateResponse("login.html", {"request": request, "error": None})


@router.post("/login")
async def login(request: Request, username: str = Form(...), password: str = Form(...)):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE username = ?", (username,))
    user = cursor.fetchone()
    conn.close()

    if user and verify_password(password, user["password_hash"]):
        request.session["user_id"] = user["id"]
        request.session["username"] = user["username"]
        request.session["display_name"] = user["display_name"]
        return RedirectResponse(url="/", status_code=302)

    return templates.TemplateResponse("login.html", {
        "request": request,
        "error": "아이디 또는 비밀번호가 올바르지 않습니다."
    })


@router.get("/logout")
async def logout(request: Request):
    request.session.clear()
    return RedirectResponse(url="/login", status_code=302)
