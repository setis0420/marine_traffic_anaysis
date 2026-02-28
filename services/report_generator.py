"""보고서 생성 서비스 (Word + PDF)"""
import os
import io
from datetime import datetime
from docx import Document
from docx.shared import Inches, Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

from services.ais_service import get_project_stats, get_project_ships
from services.gate_analysis import get_gate_lines, get_gate_crossing_stats
from database.local_db import get_connection


REPORTS_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "reports")


def ensure_reports_dir():
    os.makedirs(REPORTS_DIR, exist_ok=True)


def _get_project(project_id: int):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM projects WHERE id = ?", (project_id,))
    project = cursor.fetchone()
    conn.close()
    return dict(project) if project else None


def generate_word_report(project_id: int) -> str:
    """Word 보고서 생성"""
    ensure_reports_dir()
    project = _get_project(project_id)
    if not project:
        return None

    stats = get_project_stats(project_id)
    ships = get_project_ships(project_id)
    gate_lines = get_gate_lines(project_id)

    doc = Document()

    # 스타일 설정
    style = doc.styles["Normal"]
    font = style.font
    font.name = "맑은 고딕"
    font.size = Pt(10)

    # 제목
    title = doc.add_heading("해상교통안전진단 교통분석 보고서", level=0)
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER

    # 프로젝트 정보
    doc.add_heading("1. 프로젝트 개요", level=1)
    table = doc.add_table(rows=5, cols=2)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER

    info_data = [
        ("프로젝트명", project["name"]),
        ("분석 기간", f"{project['start_date']} ~ {project['end_date']}"),
        ("분석 범위", f"위도 {project['min_lat']}~{project['max_lat']}, 경도 {project['min_lon']}~{project['max_lon']}"),
        ("상태", project["status"]),
        ("생성일", project["created_at"]),
    ]
    for i, (key, val) in enumerate(info_data):
        table.rows[i].cells[0].text = key
        table.rows[i].cells[1].text = str(val)
        for cell in table.rows[i].cells:
            for paragraph in cell.paragraphs:
                paragraph.style.font.size = Pt(9)

    # 교통량 현황
    doc.add_heading("2. 교통량 현황", level=1)
    doc.add_paragraph(f"총 항적 데이터: {stats['total_points']:,}건")
    doc.add_paragraph(f"고유 선박 수: {stats['total_ships']:,}척")

    # 선종별 통계 테이블
    doc.add_heading("3. 선종별 통계", level=1)
    if stats["type_stats"]:
        table = doc.add_table(rows=len(stats["type_stats"]) + 1, cols=3)
        table.style = "Table Grid"
        headers = ["선종", "카테고리", "선박 수"]
        for i, h in enumerate(headers):
            table.rows[0].cells[i].text = h
            run = table.rows[0].cells[i].paragraphs[0].runs[0]
            run.bold = True

        for idx, ts in enumerate(stats["type_stats"], 1):
            table.rows[idx].cells[0].text = ts["category_kr"]
            table.rows[idx].cells[1].text = ts["category"]
            table.rows[idx].cells[2].text = str(ts["ship_count"])

    # 선박 목록
    doc.add_heading("4. 선박 목록", level=1)
    if ships:
        max_ships = min(len(ships), 50)  # 최대 50척
        table = doc.add_table(rows=max_ships + 1, cols=5)
        table.style = "Table Grid"
        headers = ["MMSI", "선명", "선종", "항적수", "관측기간"]
        for i, h in enumerate(headers):
            table.rows[0].cells[i].text = h
            run = table.rows[0].cells[i].paragraphs[0].runs[0]
            run.bold = True

        for idx, ship in enumerate(ships[:max_ships], 1):
            table.rows[idx].cells[0].text = str(ship.get("mmsi", ""))
            table.rows[idx].cells[1].text = str(ship.get("ship_name", ""))
            table.rows[idx].cells[2].text = str(ship.get("category_kr", "미분류"))
            table.rows[idx].cells[3].text = str(ship.get("point_count", 0))
            table.rows[idx].cells[4].text = f"{ship.get('first_seen', '')} ~ {ship.get('last_seen', '')}"

    # 게이트라인 분석 결과
    if gate_lines:
        doc.add_heading("5. 게이트라인 분석 결과", level=1)
        for gl in gate_lines:
            doc.add_heading(f"게이트: {gl['name']}", level=2)
            crossing_stats = get_gate_crossing_stats(gl["id"])
            doc.add_paragraph(f"총 통과 횟수: {crossing_stats['total_crossings']}회")
            doc.add_paragraph(f"고유 통과 선박: {crossing_stats['unique_ships']}척")

            if crossing_stats["direction_stats"]:
                doc.add_paragraph("방향별 통과:")
                for ds in crossing_stats["direction_stats"]:
                    doc.add_paragraph(f"  - {ds['direction']}: {ds['cnt']}회", style="List Bullet")

            if crossing_stats["type_stats"]:
                table = doc.add_table(rows=len(crossing_stats["type_stats"]) + 1, cols=3)
                table.style = "Table Grid"
                for i, h in enumerate(["선종", "선박 수", "통과 횟수"]):
                    table.rows[0].cells[i].text = h
                    run = table.rows[0].cells[i].paragraphs[0].runs[0]
                    run.bold = True
                for idx, ts in enumerate(crossing_stats["type_stats"], 1):
                    table.rows[idx].cells[0].text = ts["category_kr"]
                    table.rows[idx].cells[1].text = str(ts["ship_count"])
                    table.rows[idx].cells[2].text = str(ts["crossing_count"])

    # 하단 정보
    doc.add_paragraph("")
    doc.add_paragraph(f"보고서 생성일: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    doc.add_paragraph("해상교통안전진단 교통분석 플랫폼")

    # 저장
    filename = f"report_{project_id}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.docx"
    filepath = os.path.join(REPORTS_DIR, filename)
    doc.save(filepath)
    return filepath


def generate_pdf_report(project_id: int) -> str:
    """PDF 보고서 생성"""
    ensure_reports_dir()
    project = _get_project(project_id)
    if not project:
        return None

    stats = get_project_stats(project_id)
    ships = get_project_ships(project_id)
    gate_lines_data = get_gate_lines(project_id)

    filename = f"report_{project_id}_{datetime.now().strftime('%Y%m%d_%H%M%S')}.pdf"
    filepath = os.path.join(REPORTS_DIR, filename)

    doc = SimpleDocTemplate(filepath, pagesize=A4,
                            topMargin=2*Cm(1), bottomMargin=2*Cm(1))

    # 한글 폰트 등록 시도
    try:
        font_path = "C:/Windows/Fonts/malgun.ttf"
        if os.path.exists(font_path):
            pdfmetrics.registerFont(TTFont("MalgunGothic", font_path))
            font_name = "MalgunGothic"
        else:
            font_name = "Helvetica"
    except Exception:
        font_name = "Helvetica"

    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(
        name="KorTitle", fontName=font_name, fontSize=18,
        alignment=1, spaceAfter=20
    ))
    styles.add(ParagraphStyle(
        name="KorHeading", fontName=font_name, fontSize=14,
        spaceAfter=10, spaceBefore=15
    ))
    styles.add(ParagraphStyle(
        name="KorBody", fontName=font_name, fontSize=10,
        spaceAfter=5
    ))

    elements = []

    # 제목
    elements.append(Paragraph("해상교통안전진단 교통분석 보고서", styles["KorTitle"]))
    elements.append(Spacer(1, 20))

    # 프로젝트 정보
    elements.append(Paragraph("1. 프로젝트 개요", styles["KorHeading"]))
    info_table_data = [
        ["프로젝트명", project["name"]],
        ["분석 기간", f"{project['start_date']} ~ {project['end_date']}"],
        ["분석 범위", f"위도 {project['min_lat']}~{project['max_lat']}, 경도 {project['min_lon']}~{project['max_lon']}"],
        ["상태", project["status"]],
    ]
    info_table = Table(info_table_data, colWidths=[120, 350])
    info_table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), colors.Color(0.9, 0.9, 0.9)),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("PADDING", (0, 0), (-1, -1), 6),
    ]))
    elements.append(info_table)
    elements.append(Spacer(1, 15))

    # 교통량 현황
    elements.append(Paragraph("2. 교통량 현황", styles["KorHeading"]))
    elements.append(Paragraph(f"총 항적 데이터: {stats['total_points']:,}건", styles["KorBody"]))
    elements.append(Paragraph(f"고유 선박 수: {stats['total_ships']:,}척", styles["KorBody"]))
    elements.append(Spacer(1, 10))

    # 선종별 통계
    elements.append(Paragraph("3. 선종별 통계", styles["KorHeading"]))
    if stats["type_stats"]:
        type_table_data = [["선종", "카테고리", "선박 수"]]
        for ts in stats["type_stats"]:
            type_table_data.append([ts["category_kr"], ts["category"], str(ts["ship_count"])])
        type_table = Table(type_table_data, colWidths=[150, 150, 80])
        type_table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.Color(0.2, 0.4, 0.6)),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("FONTNAME", (0, 0), (-1, -1), font_name),
            ("FONTSIZE", (0, 0), (-1, -1), 9),
            ("PADDING", (0, 0), (-1, -1), 5),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.Color(0.95, 0.95, 0.95)]),
        ]))
        elements.append(type_table)
    elements.append(Spacer(1, 15))

    # 게이트라인 분석
    if gate_lines_data:
        elements.append(Paragraph("4. 게이트라인 분석 결과", styles["KorHeading"]))
        for gl in gate_lines_data:
            crossing_stats = get_gate_crossing_stats(gl["id"])
            elements.append(Paragraph(f"게이트: {gl['name']}", styles["KorBody"]))
            elements.append(Paragraph(
                f"  총 통과: {crossing_stats['total_crossings']}회 / 고유 선박: {crossing_stats['unique_ships']}척",
                styles["KorBody"]
            ))

    # 하단 정보
    elements.append(Spacer(1, 30))
    elements.append(Paragraph(
        f"보고서 생성일: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}",
        styles["KorBody"]
    ))
    elements.append(Paragraph("해상교통안전진단 교통분석 플랫폼", styles["KorBody"]))

    doc.build(elements)
    return filepath
