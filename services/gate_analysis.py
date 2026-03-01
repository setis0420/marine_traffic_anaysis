"""게이트라인 통과 분석 서비스"""
import math
from database.local_db import get_connection
from services.ais_service import _get_category_for_code


SHIP_GROUP_ORDER = ["화물선", "유조선", "어선", "여객선", "예인선", "기타선"]


def _get_ship_group(category):
    """선종 카테고리를 6대 그룹으로 매핑"""
    cargo_types = {"Cargo"}
    tanker_types = {"Tanker"}
    fishing_types = {"Fishing"}
    passenger_types = {"Passenger", "Pleasure"}
    tug_types = {"Towing", "Tug"}

    if category in cargo_types:
        return "화물선"
    elif category in tanker_types:
        return "유조선"
    elif category in fishing_types:
        return "어선"
    elif category in passenger_types:
        return "여객선"
    elif category in tug_types:
        return "예인선"
    else:
        return "기타선"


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


def _intersection_param(x1, y1, x2, y2, gx1, gy1, gx2, gy2):
    """두 선분의 교차점에서 게이트라인 상의 위치(0.0~1.0)를 반환"""
    dx = x2 - x1
    dy = y2 - y1
    dgx = gx2 - gx1
    dgy = gy2 - gy1

    denom = dx * dgy - dy * dgx
    if abs(denom) < 1e-15:
        return 0.5  # 평행인 경우 중앙

    t = ((gx1 - x1) * dgy - (gy1 - y1) * dgx) / denom
    u = ((gx1 - x1) * dy - (gy1 - y1) * dx) / denom

    return max(0.0, min(1.0, u))


def _haversine_distance(lat1, lon1, lat2, lon2):
    """두 지점 간 거리(미터) - Haversine"""
    R = 6371000
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2) ** 2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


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
                position = _intersection_param(x1, y1, x2, y2, gx1, gy1, gx2, gy2)
                cursor.execute("""
                    INSERT INTO gate_crossings
                    (gate_line_id, project_id, mmsi, ship_name, ship_type_code, crossing_time, direction, crossing_position)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """, (gate_id, project_id, row["mmsi"], row["ship_name"],
                      row["ship_type_code"], row["timestamp"], direction, position))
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


def get_gate_crossing_stats(gate_id: int, ship_types: list = None, segment_size: int = 100):
    """게이트라인 통과 통계 (ship_types: 선종 카테고리 필터, segment_size: 구간 크기(m))"""
    conn = get_connection()
    cursor = conn.cursor()

    # 선종 필터 JOIN/WHERE 절 구성
    if ship_types:
        placeholders = ",".join("?" * len(ship_types))
        type_join = " INNER JOIN ship_types s ON gc.ship_type_code = s.code"
        type_where = f" AND s.category IN ({placeholders})"
        type_params = list(ship_types)
    else:
        type_join = ""
        type_where = ""
        type_params = []

    # 총 통과 수
    cursor.execute(
        f"SELECT COUNT(*) as cnt FROM gate_crossings gc{type_join} WHERE gc.gate_line_id = ?{type_where}",
        (gate_id, *type_params)
    )
    total = cursor.fetchone()["cnt"]

    # 방향별 통계
    cursor.execute(f"""
        SELECT gc.direction, COUNT(*) as cnt
        FROM gate_crossings gc{type_join}
        WHERE gc.gate_line_id = ?{type_where}
        GROUP BY gc.direction
    """, (gate_id, *type_params))
    direction_stats = [dict(r) for r in cursor.fetchall()]

    # 선종별 통계
    type_join_kind = "INNER" if ship_types else "LEFT"
    cursor.execute(f"""
        SELECT COALESCE(s.category_kr, '미분류') as category_kr,
               COUNT(DISTINCT gc.mmsi) as ship_count,
               COUNT(*) as crossing_count
        FROM gate_crossings gc
        {type_join_kind} JOIN ship_types s ON gc.ship_type_code = s.code
        WHERE gc.gate_line_id = ?{type_where}
        GROUP BY s.category_kr
        ORDER BY ship_count DESC
    """, (gate_id, *type_params))
    type_stats = [dict(r) for r in cursor.fetchall()]

    # 고유 선박 수
    cursor.execute(
        f"SELECT COUNT(DISTINCT gc.mmsi) as cnt FROM gate_crossings gc{type_join} WHERE gc.gate_line_id = ?{type_where}",
        (gate_id, *type_params)
    )
    unique_ships = cursor.fetchone()["cnt"]

    # 시간대별 통계 (0~23시)
    cursor.execute(f"""
        SELECT CAST(SUBSTR(gc.crossing_time, 12, 2) AS INTEGER) as hour,
               COUNT(*) as cnt
        FROM gate_crossings gc{type_join}
        WHERE gc.gate_line_id = ?{type_where}
              AND gc.crossing_time IS NOT NULL AND LENGTH(gc.crossing_time) >= 13
        GROUP BY hour
        ORDER BY hour
    """, (gate_id, *type_params))
    hour_stats_raw = {r["hour"]: r["cnt"] for r in cursor.fetchall()}
    hour_stats = [{"hour": h, "cnt": hour_stats_raw.get(h, 0)} for h in range(24)]

    # 월별 × 선종별 통과척수 (6대 선종 그룹)
    cursor.execute(f"""
        SELECT gc.mmsi, gc.ship_type_code, gc.crossing_time,
               s.category
        FROM gate_crossings gc
        {type_join_kind} JOIN ship_types s ON gc.ship_type_code = s.code
        WHERE gc.gate_line_id = ?{type_where}
    """, (gate_id, *type_params))

    month_group = {}
    for row in cursor.fetchall():
        row = dict(row)
        ts = row.get("crossing_time", "")
        if not ts or len(ts) < 7:
            continue
        try:
            month = int(ts[5:7])
        except (ValueError, IndexError):
            continue

        cat = row.get("category")
        if cat is None:
            cat, _ = _get_category_for_code(row.get("ship_type_code"))
        group = _get_ship_group(cat)
        mmsi = row.get("mmsi")

        if month not in month_group:
            month_group[month] = {g: set() for g in SHIP_GROUP_ORDER}
        month_group[month][group].add(mmsi)

    mts_rows = []
    totals = {g: set() for g in SHIP_GROUP_ORDER}
    for m in sorted(month_group.keys()):
        row = {"month": m}
        row_total = 0
        for g in SHIP_GROUP_ORDER:
            cnt = len(month_group[m][g])
            row[g] = cnt
            row_total += cnt
            totals[g].update(month_group[m][g])
        row["합계"] = row_total
        mts_rows.append(row)

    total_row = {"month": 0}
    grand_total = 0
    for g in SHIP_GROUP_ORDER:
        cnt = len(totals[g])
        total_row[g] = cnt
        grand_total += cnt
    total_row["합계"] = grand_total
    mts_rows.append(total_row)

    month_type_stats = {"columns": SHIP_GROUP_ORDER + ["합계"], "rows": mts_rows}

    # 게이트라인 정보 (구간별 흐름 시각화용)
    cursor.execute("SELECT * FROM gate_lines WHERE id = ?", (gate_id,))
    gate_row = cursor.fetchone()
    gate_info = dict(gate_row) if gate_row else None

    # 구간별 교통 흐름
    segment_size = max(10, min(1000, segment_size))  # 10m ~ 1000m 제한
    segment_flow = []
    if gate_info and total > 0:
        gate_length = _haversine_distance(
            gate_info["start_lat"], gate_info["start_lon"],
            gate_info["end_lat"], gate_info["end_lon"]
        )
        num_segments = max(1, int(math.ceil(gate_length / segment_size)))

        cursor.execute(f"""
            SELECT gc.crossing_position, gc.direction
            FROM gate_crossings gc{type_join}
            WHERE gc.gate_line_id = ?{type_where}
                  AND gc.crossing_position IS NOT NULL
        """, (gate_id, *type_params))

        # 구간별 방향 카운트 초기화
        seg_data = [{"forward": 0, "reverse": 0} for _ in range(num_segments)]
        for row in cursor.fetchall():
            row = dict(row)
            pos = row["crossing_position"]
            seg_idx = min(int(pos * num_segments), num_segments - 1)
            if row["direction"] == "정방향":
                seg_data[seg_idx]["forward"] += 1
            elif row["direction"] == "역방향":
                seg_data[seg_idx]["reverse"] += 1

        segment_flow = {
            "gate_length": round(gate_length, 1),
            "segment_size": segment_size,
            "num_segments": num_segments,
            "start_lat": gate_info["start_lat"],
            "start_lon": gate_info["start_lon"],
            "end_lat": gate_info["end_lat"],
            "end_lon": gate_info["end_lon"],
            "segments": seg_data
        }

    conn.close()
    return {
        "total_crossings": total,
        "unique_ships": unique_ships,
        "direction_stats": direction_stats,
        "type_stats": type_stats,
        "hour_stats": hour_stats,
        "month_type_stats": month_type_stats,
        "segment_flow": segment_flow
    }
