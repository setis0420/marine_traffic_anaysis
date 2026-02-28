from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, JSONResponse
from routers.auth import get_current_user
from services.report_generator import generate_word_report, generate_pdf_report

router = APIRouter(prefix="/api/report")


@router.get("/{project_id}/word")
async def download_word(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    filepath = generate_word_report(project_id)
    if not filepath:
        return JSONResponse({"error": "보고서 생성 실패"}, status_code=500)

    return FileResponse(
        filepath,
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        filename=filepath.split("/")[-1].split("\\")[-1]
    )


@router.get("/{project_id}/pdf")
async def download_pdf(request: Request, project_id: int):
    user = get_current_user(request)
    if not user:
        return JSONResponse({"error": "로그인 필요"}, status_code=401)

    filepath = generate_pdf_report(project_id)
    if not filepath:
        return JSONResponse({"error": "보고서 생성 실패"}, status_code=500)

    return FileResponse(
        filepath,
        media_type="application/pdf",
        filename=filepath.split("/")[-1].split("\\")[-1]
    )
