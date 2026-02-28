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
    ais_rows = fetch_ais_data(
        start_date=project["start_date"],
        end_date=project["end_date"],
        min_lat=project["min_lat"],
        max_lat=project["max_lat"],
        min_lon=project["min_lon"],
        max_lon=project["max_lon"]
    )

    if not ais_rows:
        # AIS DB 연결 실패 시 데모 데이터 없이 빈 상태 유지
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
                                  cog, sog, heading, ship_type_code, nav_status, timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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


def get_project_ais_data(project_id: int, ship_type_filter: list = None):
    """프로젝트의 AIS 데이터 조회 (선종 필터 가능)"""
    conn = get_connection()
    cursor = conn.cursor()

    if ship_type_filter:
        placeholders = ",".join("?" * len(ship_type_filter))
        query = f"""
            SELECT a.*, s.category, s.category_kr
            FROM ais_data a
            LEFT JOIN ship_types s ON a.ship_type_code = s.code
            WHERE a.project_id = ?
            AND s.category IN ({placeholders})
            ORDER BY a.mmsi, a.timestamp
        """
        cursor.execute(query, [project_id] + ship_type_filter)
    else:
        cursor.execute("""
            SELECT a.*, s.category, s.category_kr
            FROM ais_data a
            LEFT JOIN ship_types s ON a.ship_type_code = s.code
            WHERE a.project_id = ?
            ORDER BY a.mmsi, a.timestamp
        """, (project_id,))

    rows = [dict(row) for row in cursor.fetchall()]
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

    # 총 데이터 수
    cursor.execute("SELECT COUNT(*) as cnt FROM ais_data WHERE project_id = ?", (project_id,))
    total_points = cursor.fetchone()["cnt"]

    # 고유 선박 수
    cursor.execute("SELECT COUNT(DISTINCT mmsi) as cnt FROM ais_data WHERE project_id = ?", (project_id,))
    total_ships = cursor.fetchone()["cnt"]

    # 선종별 통계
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

    conn.close()
    return {
        "total_points": total_points,
        "total_ships": total_ships,
        "type_stats": type_stats
    }
