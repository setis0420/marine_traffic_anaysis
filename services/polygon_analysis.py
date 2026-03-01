"""다각형 영역 내 선박 분석 서비스"""
import json
from database.local_db import get_connection
from services.ais_service import _get_category_for_code


def _point_in_polygon(px, py, polygon):
    """Ray-casting 알고리즘으로 점이 다각형 안에 있는지 판별
    polygon: [(lon, lat), (lon, lat), ...]
    """
    n = len(polygon)
    inside = False
    j = n - 1
    for i in range(n):
        xi, yi = polygon[i]
        xj, yj = polygon[j]
        if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside


def _get_ship_group(category):
    """선종 카테고리를 6대 그룹으로 매핑"""
    cargo_types = {"Cargo"}
    tanker_types = {"Tanker"}
    fishing_types = {"Fishing"}
    passenger_types = {"Passenger", "Pleasure"}
    tug_types = {"Towing", "Tug"}
    # 나머지는 기타선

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


SHIP_GROUP_ORDER = ["화물선", "유조선", "어선", "여객선", "예인선", "기타선"]


def _calc_monthly_type_stats(points):
    """월별 × 선종별 고유 선박 척수 계산"""
    # {month: {group: set(mmsi)}}
    month_group = {}
    for p in points:
        ts = p.get("timestamp", "")
        if not ts or len(ts) < 7:
            continue
        try:
            month = int(ts[5:7])
        except (ValueError, IndexError):
            continue

        cat = p.get("category", "Unknown")
        group = _get_ship_group(cat)
        mmsi = p.get("mmsi")

        if month not in month_group:
            month_group[month] = {g: set() for g in SHIP_GROUP_ORDER}
        month_group[month][group].add(mmsi)

    # 결과 생성
    rows = []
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
        rows.append(row)

    # 총합계 행
    total_row = {"month": 0}  # 0 = 총합계
    grand_total = 0
    for g in SHIP_GROUP_ORDER:
        cnt = len(totals[g])
        total_row[g] = cnt
        grand_total += cnt
    total_row["합계"] = grand_total
    rows.append(total_row)

    return {
        "columns": SHIP_GROUP_ORDER + ["합계"],
        "rows": rows
    }


def create_analysis_polygon(project_id: int, name: str, coordinates: list):
    """분석 다각형 생성
    coordinates: [{"lat": float, "lon": float}, ...]
    """
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO analysis_polygons (project_id, name, coordinates)
        VALUES (?, ?, ?)
    """, (project_id, name, json.dumps(coordinates)))
    polygon_id = cursor.lastrowid
    conn.commit()
    conn.close()
    return polygon_id


def get_analysis_polygons(project_id: int):
    """프로젝트의 분석 다각형 목록"""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM analysis_polygons WHERE project_id = ?", (project_id,))
    rows = []
    for row in cursor.fetchall():
        r = dict(row)
        r["coordinates"] = json.loads(r["coordinates"])
        rows.append(r)
    conn.close()
    return rows


def delete_analysis_polygon(polygon_id: int):
    """분석 다각형 삭제"""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM analysis_polygons WHERE id = ?", (polygon_id,))
    conn.commit()
    conn.close()


def analyze_polygon_area(polygon_id: int):
    """다각형 영역 내 선박 통계 분석"""
    conn = get_connection()
    cursor = conn.cursor()

    # 다각형 정보
    cursor.execute("SELECT * FROM analysis_polygons WHERE id = ?", (polygon_id,))
    poly_row = cursor.fetchone()
    if not poly_row:
        conn.close()
        return {"success": False, "message": "다각형을 찾을 수 없습니다."}

    poly_row = dict(poly_row)
    project_id = poly_row["project_id"]
    coords = json.loads(poly_row["coordinates"])

    # 다각형 좌표 (lon, lat) 튜플 리스트
    polygon = [(c["lon"], c["lat"]) for c in coords]

    # 바운딩 박스로 1차 필터링
    min_lon = min(c[0] for c in polygon)
    max_lon = max(c[0] for c in polygon)
    min_lat = min(c[1] for c in polygon)
    max_lat = max(c[1] for c in polygon)

    cursor.execute("""
        SELECT a.mmsi, a.ship_name, a.ship_type_code, a.latitude, a.longitude,
               a.sog, a.timestamp,
               s.category, s.category_kr
        FROM ais_data a
        LEFT JOIN ship_types s ON a.ship_type_code = s.code
        WHERE a.project_id = ?
          AND a.latitude BETWEEN ? AND ?
          AND a.longitude BETWEEN ? AND ?
        ORDER BY a.mmsi, a.timestamp
    """, (project_id, min_lat, max_lat, min_lon, max_lon))

    # 다각형 내부 데이터 필터링
    inside_points = []
    for row in cursor.fetchall():
        row = dict(row)
        if _point_in_polygon(row["longitude"], row["latitude"], polygon):
            # 카테고리 매핑
            if row.get("category") is None:
                cat, cat_kr = _get_category_for_code(row.get("ship_type_code"))
                row["category"] = cat
                row["category_kr"] = cat_kr
            inside_points.append(row)

    conn.close()

    if not inside_points:
        return {
            "success": True,
            "polygon_id": polygon_id,
            "polygon_name": poly_row["name"],
            "total_points": 0,
            "unique_ships": 0,
            "type_stats": [],
            "hour_stats": [{"hour": h, "cnt": 0} for h in range(24)],
            "speed_stats": [],
            "month_type_stats": {"columns": SHIP_GROUP_ORDER + ["합계"], "rows": []}
        }

    # === 통계 계산 ===

    # 1. 선종별 통계
    type_map = {}
    ship_set = set()
    for p in inside_points:
        cat_kr = p.get("category_kr", "미분류")
        cat = p.get("category", "Unknown")
        mmsi = p.get("mmsi")
        ship_set.add(mmsi)
        if cat_kr not in type_map:
            type_map[cat_kr] = {"category": cat, "category_kr": cat_kr, "ships": set(), "point_count": 0}
        type_map[cat_kr]["ships"].add(mmsi)
        type_map[cat_kr]["point_count"] += 1

    type_stats = []
    for cat_kr, info in sorted(type_map.items(), key=lambda x: len(x[1]["ships"]), reverse=True):
        type_stats.append({
            "category": info["category"],
            "category_kr": cat_kr,
            "ship_count": len(info["ships"]),
            "point_count": info["point_count"]
        })

    # 2. 시간대별 통계
    hour_counts = {h: 0 for h in range(24)}
    for p in inside_points:
        ts = p.get("timestamp", "")
        if ts and len(ts) >= 13:
            try:
                hour = int(ts[11:13])
                hour_counts[hour] += 1
            except (ValueError, IndexError):
                pass
    hour_stats = [{"hour": h, "cnt": hour_counts[h]} for h in range(24)]

    # 3. 속력별 통계 (0-3, 3-6, 6-9, 9-12, 12-15, 15+ knots)
    speed_ranges = [
        (0, 3, "0-3 kts"),
        (3, 6, "3-6 kts"),
        (6, 9, "6-9 kts"),
        (9, 12, "9-12 kts"),
        (12, 15, "12-15 kts"),
        (15, 999, "15+ kts")
    ]
    speed_counts = {label: {"ships": set(), "point_count": 0} for _, _, label in speed_ranges}
    for p in inside_points:
        sog = p.get("sog")
        if sog is None:
            continue
        sog = float(sog)
        for low, high, label in speed_ranges:
            if low <= sog < high:
                speed_counts[label]["ships"].add(p.get("mmsi"))
                speed_counts[label]["point_count"] += 1
                break

    speed_stats = []
    for _, _, label in speed_ranges:
        info = speed_counts[label]
        speed_stats.append({
            "range": label,
            "ship_count": len(info["ships"]),
            "point_count": info["point_count"]
        })

    # 4. 월별 × 선종별 통과 척수 (6대 선종 그룹)
    month_type_stats = _calc_monthly_type_stats(inside_points)

    return {
        "success": True,
        "polygon_id": polygon_id,
        "polygon_name": poly_row["name"],
        "total_points": len(inside_points),
        "unique_ships": len(ship_set),
        "type_stats": type_stats,
        "hour_stats": hour_stats,
        "speed_stats": speed_stats,
        "month_type_stats": month_type_stats
    }
