import psycopg2
from psycopg2.extras import RealDictCursor
from datetime import datetime, timedelta
from config import settings


def get_ais_connection():
    """AIS PostgreSQL DB 연결"""
    try:
        conn = psycopg2.connect(
            host=settings.AIS_DB_HOST,
            port=settings.AIS_DB_PORT,
            dbname=settings.AIS_DB_NAME,
            user=settings.AIS_DB_USER,
            password=settings.AIS_DB_PASSWORD,
            cursor_factory=RealDictCursor,
            connect_timeout=10
        )
        return conn
    except Exception as e:
        print(f"AIS DB 연결 실패: {e}")
        return None


def test_ais_connection():
    """AIS DB 연결 테스트"""
    conn = get_ais_connection()
    if conn:
        conn.close()
        return True
    return False


def _get_monthly_tables(start_date_str, end_date_str):
    """기간에 해당하는 월별 테이블명 목록 생성 (db202401 형식)"""
    start = datetime.strptime(start_date_str, "%Y-%m-%d")
    end = datetime.strptime(end_date_str, "%Y-%m-%d")

    tables = []
    current = start.replace(day=1)
    while current <= end:
        table_name = f"db{current.strftime('%Y%m')}"
        tables.append(table_name)
        # 다음 달로
        if current.month == 12:
            current = current.replace(year=current.year + 1, month=1)
        else:
            current = current.replace(month=current.month + 1)

    return tables


def _get_static_tables(start_date_str, end_date_str):
    """기간에 해당하는 연도별 정적 데이터 테이블명 (dbstatic2024 형식)"""
    start_year = int(start_date_str[:4])
    end_year = int(end_date_str[:4])
    return [f"dbstatic{y}" for y in range(start_year, end_year + 1)]


def _check_table_exists(cursor, table_name):
    """테이블 존재 여부 확인"""
    cursor.execute("""
        SELECT EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = %s
        )
    """, (table_name,))
    return cursor.fetchone()["exists"]


def fetch_ais_data(start_date, end_date, min_lat, max_lat, min_lon, max_lon,
                    resample_minutes=5):
    """
    AIS DB에서 기간/범위에 해당하는 데이터 조회.
    - 동적 테이블(dbYYYYMM): 위치 데이터 (lon/lat은 1/10000000도 단위 정수)
    - 정적 테이블(dbstaticYYYY): 선박 정보 (선명, 선종 등)
    - resample_minutes: 선박별 리샘플링 간격 (분). 데이터 양 조절용.
    """
    conn = get_ais_connection()
    if not conn:
        return []

    try:
        cursor = conn.cursor()

        # 좌표를 DB 저장 형식으로 변환 (도 → 1/10000000도 정수)
        min_lon_int = int(min_lon * 10000000)
        max_lon_int = int(max_lon * 10000000)
        min_lat_int = int(min_lat * 10000000)
        max_lat_int = int(max_lat * 10000000)

        # 리샘플링 간격 (초)
        resample_seconds = f"{resample_minutes} minutes"

        # 월별 테이블에서 동적 데이터 조회
        monthly_tables = _get_monthly_tables(start_date, end_date)
        all_rows = []

        for table in monthly_tables:
            if not _check_table_exists(cursor, table):
                print(f"  테이블 없음: {table}")
                continue

            print(f"  조회 중: {table} (리샘플링 {resample_minutes}분)...")
            # DISTINCT ON + 시간 버킷으로 리샘플링
            query = f"""
                SELECT DISTINCT ON (mmsi, time_bucket)
                    mmsi,
                    datetime,
                    lat,
                    lon,
                    sog,
                    cog,
                    heading,
                    nav_status,
                    date_trunc('hour', datetime)
                        + (EXTRACT(MINUTE FROM datetime)::int / {resample_minutes})
                        * interval '{resample_seconds}' AS time_bucket
                FROM {table}
                WHERE datetime >= %s
                  AND datetime <= %s
                  AND lat BETWEEN %s AND %s
                  AND lon BETWEEN %s AND %s
                ORDER BY mmsi, time_bucket, datetime
            """
            cursor.execute(query, (
                f"{start_date} 00:00:00",
                f"{end_date} 23:59:59",
                min_lat_int, max_lat_int,
                min_lon_int, max_lon_int
            ))
            rows = cursor.fetchall()
            all_rows.extend([dict(r) for r in rows])
            print(f"    → {len(rows)}건")

        if not all_rows:
            return []

        # 고유 MMSI 추출
        mmsi_set = set(r["mmsi"] for r in all_rows)
        print(f"  고유 선박 수: {len(mmsi_set)}")

        # shipinfo 테이블에서 선박 정보 매칭
        ship_info = {}  # mmsi → {shipname, shiptype, imo_num, ...}

        mmsi_list = list(mmsi_set)
        batch_size = 500
        for i in range(0, len(mmsi_list), batch_size):
            batch = mmsi_list[i:i + batch_size]
            placeholders = ",".join(["%s"] * len(batch))
            query = f"""
                SELECT mmsi, shipname, shiptype, imo_num, dim_a, dim_b, loa
                FROM shipinfo
                WHERE mmsi IN ({placeholders})
            """
            try:
                cursor.execute(query, batch)
            except Exception as e:
                conn.rollback()
                print(f"  shipinfo 조회 실패: {e}")
                break
            for row in cursor.fetchall():
                row = dict(row)
                # 선박 길이: loa 우선, 없으면 dim_a + dim_b
                loa = row.get("loa")
                if loa and loa > 0:
                    row["ship_length"] = loa
                else:
                    a = row.get("dim_a") or 0
                    b = row.get("dim_b") or 0
                    row["ship_length"] = (a + b) if (a + b) > 0 else None
                # 컬럼명 호환: shiptype → shiptypecode
                row["shiptypecode"] = row.get("shiptype")
                ship_info[row["mmsi"]] = row

        print(f"  선박 정보 매칭: {len(ship_info)}척")

        # 동적 + 정적 데이터 결합 및 좌표 변환
        result = []
        for row in all_rows:
            info = ship_info.get(row["mmsi"], {})
            result.append({
                "mmsi": str(row["mmsi"]),
                "imo": str(info.get("imo_num", "")),
                "ship_name": info.get("shipname", ""),
                "latitude": row["lat"] / 10000000.0,
                "longitude": row["lon"] / 10000000.0,
                "cog": row["cog"] / 10.0 if row["cog"] is not None else None,
                "sog": row["sog"] / 10.0 if row["sog"] is not None else None,
                "heading": row["heading"] if row["heading"] is not None and row["heading"] < 360 else None,
                "ship_type_code": info.get("shiptypecode"),
                "nav_status": row["nav_status"],
                "ship_length": info.get("ship_length"),
                "timestamp": str(row["datetime"])
            })

        return result

    except Exception as e:
        print(f"AIS 데이터 조회 실패: {e}")
        import traceback
        traceback.print_exc()
        return []
    finally:
        conn.close()
