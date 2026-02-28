"""게이트라인 통과 분석 서비스"""
from database.local_db import get_connection


def _ccw(ax, ay, bx, by, cx, cy):
    """세 점의 방향 판별 (Counter-Clockwise)"""
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)


def _segments_intersect(x1, y1, x2, y2, x3, y3, x4, y4):
    """두 선분이 교차하는지 판별"""
    d1 = _ccw(x3, y3, x4, y4, x1, y1)
    d2 = _ccw(x3, y3, x4, y4, x2, y2)
    d3 = _ccw(x1, y1, x2, y2, x3, y3)
    d4 = _ccw(x1, y1, x2, y2, x4, y4)

    if ((d1 > 0 and d2 < 0) or (d1 < 0 and d2 > 0)) and \
       ((d3 > 0 and d4 < 0) or (d3 < 0 and d4 > 0)):
        return True

    if d1 == 0 and _on_segment(x3, y3, x4, y4, x1, y1):
        return True
    if d2 == 0 and _on_segment(x3, y3, x4, y4, x2, y2):
        return True
    if d3 == 0 and _on_segment(x1, y1, x2, y2, x3, y3):
        return True
    if d4 == 0 and _on_segment(x1, y1, x2, y2, x4, y4):
        return True

    return False


def _on_segment(px, py, qx, qy, rx, ry):
    """점 r이 선분 pq 위에 있는지"""
    return min(px, qx) <= rx <= max(px, qx) and min(py, qy) <= ry <= max(py, qy)


def _crossing_direction(x1, y1, x2, y2, gx1, gy1, gx2, gy2):
    """게이트라인 기준 통과 방향 판별"""
    cross = (gx2 - gx1) * (y2 - y1) - (gy2 - gy1) * (x2 - x1)
    if cross > 0:
        return "정방향"
    elif cross < 0:
        return "역방향"
    return "평행"


def create_gate_line(project_id: int, name: str, start_lat: float, start_lon: float,
                     end_lat: float, end_lon: float):
    """게이트라인 생성"""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO gate_lines (project_id, name, start_lat, start_lon, end_lat, end_lon)
        VALUES (?, ?, ?, ?, ?, ?)
    """, (project_id, name, start_lat, start_lon, end_lat, end_lon))
    gate_id = cursor.lastrowid
    conn.commit()
    conn.close()
    return gate_id


def get_gate_lines(project_id: int):
    """프로젝트의 게이트라인 목록"""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM gate_lines WHERE project_id = ?", (project_id,))
    rows = [dict(row) for row in cursor.fetchall()]
    conn.close()
    return rows


def delete_gate_line(gate_id: int):
    """게이트라인 삭제"""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM gate_crossings WHERE gate_line_id = ?", (gate_id,))
    cursor.execute("DELETE FROM gate_lines WHERE id = ?", (gate_id,))
    conn.commit()
    conn.close()


def analyze_gate_crossings(gate_id: int):
    """게이트라인 통과 선박 분석"""
    conn = get_connection()
    cursor = conn.cursor()

    # 게이트라인 정보
    cursor.execute("SELECT * FROM gate_lines WHERE id = ?", (gate_id,))
    gate = cursor.fetchone()
    if not gate:
        conn.close()
        return {"success": False, "message": "게이트라인을 찾을 수 없습니다."}

    gate = dict(gate)
    project_id = gate["project_id"]
    gx1, gy1 = gate["start_lon"], gate["start_lat"]
    gx2, gy2 = gate["end_lon"], gate["end_lat"]

    # 기존 통과 기록 삭제
    cursor.execute("DELETE FROM gate_crossings WHERE gate_line_id = ?", (gate_id,))

    # 프로젝트의 모든 선박 항적 조회 (mmsi별, 시간순)
    cursor.execute("""
        SELECT a.mmsi, a.ship_name, a.ship_type_code, a.latitude, a.longitude, a.timestamp
        FROM ais_data a
        WHERE a.project_id = ?
        ORDER BY a.mmsi, a.timestamp
    """, (project_id,))
    rows = cursor.fetchall()

    crossings = []
    prev_row = None

    for row in rows:
        row = dict(row)
        if prev_row and prev_row["mmsi"] == row["mmsi"]:
            x1, y1 = prev_row["longitude"], prev_row["latitude"]
            x2, y2 = row["longitude"], row["latitude"]

            if _segments_intersect(x1, y1, x2, y2, gx1, gy1, gx2, gy2):
                direction = _crossing_direction(x1, y1, x2, y2, gx1, gy1, gx2, gy2)
                cursor.execute("""
                    INSERT INTO gate_crossings
                    (gate_line_id, project_id, mmsi, ship_name, ship_type_code, crossing_time, direction)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                """, (gate_id, project_id, row["mmsi"], row["ship_name"],
                      row["ship_type_code"], row["timestamp"], direction))
                crossings.append({
                    "mmsi": row["mmsi"],
                    "ship_name": row["ship_name"],
                    "ship_type_code": row["ship_type_code"],
                    "crossing_time": row["timestamp"],
                    "direction": direction
                })
        prev_row = row

    conn.commit()
    conn.close()

    return {
        "success": True,
        "gate_id": gate_id,
        "gate_name": gate["name"],
        "total_crossings": len(crossings),
        "crossings": crossings
    }


def get_gate_crossing_stats(gate_id: int):
    """게이트라인 통과 통계"""
    conn = get_connection()
    cursor = conn.cursor()

    # 총 통과 수
    cursor.execute("SELECT COUNT(*) as cnt FROM gate_crossings WHERE gate_line_id = ?", (gate_id,))
    total = cursor.fetchone()["cnt"]

    # 방향별 통계
    cursor.execute("""
        SELECT direction, COUNT(*) as cnt
        FROM gate_crossings WHERE gate_line_id = ?
        GROUP BY direction
    """, (gate_id,))
    direction_stats = [dict(r) for r in cursor.fetchall()]

    # 선종별 통계
    cursor.execute("""
        SELECT COALESCE(s.category_kr, '미분류') as category_kr,
               COUNT(DISTINCT gc.mmsi) as ship_count,
               COUNT(*) as crossing_count
        FROM gate_crossings gc
        LEFT JOIN ship_types s ON gc.ship_type_code = s.code
        WHERE gc.gate_line_id = ?
        GROUP BY s.category_kr
        ORDER BY ship_count DESC
    """, (gate_id,))
    type_stats = [dict(r) for r in cursor.fetchall()]

    # 고유 선박 수
    cursor.execute(
        "SELECT COUNT(DISTINCT mmsi) as cnt FROM gate_crossings WHERE gate_line_id = ?",
        (gate_id,)
    )
    unique_ships = cursor.fetchone()["cnt"]

    conn.close()
    return {
        "total_crossings": total,
        "unique_ships": unique_ships,
        "direction_stats": direction_stats,
        "type_stats": type_stats
    }
