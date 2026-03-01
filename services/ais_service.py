from database.local_db import get_connection
from database.ais_db import fetch_ais_data


def load_ais_data_for_project(project_id: int):
    """프로젝트 설정에 따라 AIS 데이터를 가져와서 로컬 DB에 저장"""
    conn = get_connection()
    cursor = conn.cursor()

    # 프로젝트 정보 조회
    cursor.execute("SELECT * FROM projects WHERE id = ?", (project_id,))
    project = cursor.fetchone()
    if not project:
        conn.close()
        return {"success": False, "message": "프로젝트를 찾을 수 없습니다."}

    # 기존 데이터 삭제 (재로드)
    cursor.execute("DELETE FROM ais_data WHERE project_id = ?", (project_id,))

    # AIS DB에서 데이터 가져오기
    resample_min = project["resample_minutes"] if "resample_minutes" in project.keys() else 5
    ais_rows = fetch_ais_data(
        start_date=project["start_date"],
        end_date=project["end_date"],
        min_lat=project["min_lat"],
        max_lat=project["max_lat"],
        min_lon=project["min_lon"],
        max_lon=project["max_lon"],
        resample_minutes=resample_min
    )

    if not ais_rows:
        cursor.execute(
            "UPDATE projects SET data_loaded = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (project_id,)
        )
        conn.commit()
        conn.close()
        return {"success": True, "message": "AIS 서버에서 데이터를 가져올 수 없습니다. 연결 설정을 확인하세요.", "count": 0}

    # 로컬 DB에 저장
    for row in ais_rows:
        cursor.execute("""
            INSERT INTO ais_data (project_id, mmsi, imo, ship_name, latitude, longitude,
                                  cog, sog, heading, ship_type_code, nav_status, ship_length, timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            project_id,
            row.get("mmsi"),
            row.get("imo"),
            row.get("ship_name"),
            row.get("latitude"),
            row.get("longitude"),
            row.get("cog"),
            row.get("sog"),
            row.get("heading"),
            row.get("ship_type_code"),
            row.get("nav_status"),
            row.get("ship_length"),
            str(row.get("timestamp", ""))
        ))

    # 프로젝트 데이터 로드 완료 표시
    cursor.execute(
        "UPDATE projects SET data_loaded = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        (project_id,)
    )
    conn.commit()
    conn.close()

    return {"success": True, "message": f"{len(ais_rows)}건의 AIS 데이터를 로드했습니다.", "count": len(ais_rows)}


def _get_category_for_code(code):
    """AIS ship type code → category 매핑 (테이블에 없는 코드도 범위로 처리)"""
    if code is None:
        return "Unknown", "미분류"
    code = int(code)
    if 20 <= code <= 29:
        return "WIG", "수면비행선"
    elif code == 30:
        return "Fishing", "어선"
    elif 31 <= code <= 32:
        return "Towing", "예인선"
    elif code == 33:
        return "Dredging", "준설선"
    elif code == 36:
        return "Sailing", "범선"
    elif code == 37:
        return "Pleasure", "유선"
    elif 40 <= code <= 49:
        return "HSC", "고속선"
    elif code == 50:
        return "Pilot", "도선선"
    elif code == 51:
        return "SAR", "수색구조선"
    elif code == 52:
        return "Tug", "예인선"
    elif 60 <= code <= 69:
        return "Passenger", "여객선"
    elif 70 <= code <= 79:
        return "Cargo", "화물선"
    elif 80 <= code <= 89:
        return "Tanker", "유조선"
    elif 90 <= code <= 99:
        return "Other", "기타"
    else:
        return "Other", "기타"


def get_project_ais_data(project_id: int, ship_type_filter: list = None,
                          start_date: str = None, end_date: str = None,
                          min_length: float = None, max_length: float = None):
    """프로젝트의 AIS 데이터 조회 (선종/기간/길이 필터 가능)"""
    conn = get_connection()
    cursor = conn.cursor()

    query = """
        SELECT a.*, s.category, s.category_kr
        FROM ais_data a
        LEFT JOIN ship_types s ON a.ship_type_code = s.code
        WHERE a.project_id = ?
    """
    params = [project_id]

    if start_date:
        query += " AND a.timestamp >= ?"
        params.append(f"{start_date} 00:00:00")

    if end_date:
        query += " AND a.timestamp <= ?"
        params.append(f"{end_date} 23:59:59")

    if min_length is not None:
        query += " AND a.ship_length IS NOT NULL AND a.ship_length >= ?"
        params.append(min_length)

    if max_length is not None:
        query += " AND (a.ship_length IS NULL OR a.ship_length <= ?)"
        params.append(max_length)

    query += " ORDER BY a.mmsi, a.timestamp"
    cursor.execute(query, params)

    rows = []
    for row in cursor.fetchall():
        row = dict(row)
        if row.get("category") is None:
            cat, cat_kr = _get_category_for_code(row.get("ship_type_code"))
            row["category"] = cat
            row["category_kr"] = cat_kr
        rows.append(row)

    # 선종 필터 적용 (카테고리 매핑 후 필터)
    if ship_type_filter:
        rows = [r for r in rows if r.get("category") in ship_type_filter]

    conn.close()
    return rows


def get_project_ships(project_id: int):
    """프로젝트의 고유 선박 목록"""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT DISTINCT a.mmsi, a.ship_name, a.ship_type_code,
               s.category, s.category_kr,
               COUNT(*) as point_count,
               MIN(a.timestamp) as first_seen,
               MAX(a.timestamp) as last_seen
        FROM ais_data a
        LEFT JOIN ship_types s ON a.ship_type_code = s.code
        WHERE a.project_id = ?
        GROUP BY a.mmsi
        ORDER BY a.ship_name
    """, (project_id,))
    rows = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return rows


def get_project_stats(project_id: int):
    """프로젝트 통계"""
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("SELECT COUNT(*) as cnt FROM ais_data WHERE project_id = ?", (project_id,))
    total_points = cursor.fetchone()["cnt"]

    cursor.execute("SELECT COUNT(DISTINCT mmsi) as cnt FROM ais_data WHERE project_id = ?", (project_id,))
    total_ships = cursor.fetchone()["cnt"]

    cursor.execute("""
        SELECT COALESCE(s.category_kr, '미분류') as category_kr,
               COALESCE(s.category, 'Unknown') as category,
               COUNT(DISTINCT a.mmsi) as ship_count
        FROM ais_data a
        LEFT JOIN ship_types s ON a.ship_type_code = s.code
        WHERE a.project_id = ?
        GROUP BY s.category
        ORDER BY ship_count DESC
    """, (project_id,))
    type_stats = [dict(row) for row in cursor.fetchall()]

    # 길이 범위
    cursor.execute("""
        SELECT MIN(ship_length) as min_len, MAX(ship_length) as max_len
        FROM ais_data WHERE project_id = ? AND ship_length IS NOT NULL AND ship_length > 0
    """, (project_id,))
    len_row = cursor.fetchone()
    length_range = {
        "min": len_row["min_len"] if len_row["min_len"] else None,
        "max": len_row["max_len"] if len_row["max_len"] else None
    }

    conn.close()
    return {
        "total_points": total_points,
        "total_ships": total_ships,
        "type_stats": type_stats,
        "length_range": length_range
    }
