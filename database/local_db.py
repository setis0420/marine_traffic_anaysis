import sqlite3
import os
from config import settings


def get_db_path():
    return os.path.join(os.path.dirname(os.path.dirname(__file__)), settings.LOCAL_DB_PATH)


def get_connection():
    conn = sqlite3.connect(get_db_path())
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def _migrate_db(conn):
    """기존 DB 스키마 마이그레이션"""
    cursor = conn.cursor()

    # ais_data 테이블에 ship_length 컬럼 추가 (기존 DB 호환)
    cursor.execute("PRAGMA table_info(ais_data)")
    columns = [row[1] for row in cursor.fetchall()]
    if 'ship_length' not in columns and len(columns) > 0:
        cursor.execute("ALTER TABLE ais_data ADD COLUMN ship_length REAL")
        print("  마이그레이션: ais_data.ship_length 컬럼 추가")

    # projects 테이블에 resample_minutes 컬럼 추가
    cursor.execute("PRAGMA table_info(projects)")
    columns = [row[1] for row in cursor.fetchall()]
    if 'resample_minutes' not in columns and len(columns) > 0:
        cursor.execute("ALTER TABLE projects ADD COLUMN resample_minutes INTEGER DEFAULT 5")
        print("  마이그레이션: projects.resample_minutes 컬럼 추가")

    # gate_crossings 테이블에 crossing_position 컬럼 추가
    cursor.execute("PRAGMA table_info(gate_crossings)")
    columns = [row[1] for row in cursor.fetchall()]
    if 'crossing_position' not in columns and len(columns) > 0:
        cursor.execute("ALTER TABLE gate_crossings ADD COLUMN crossing_position REAL")
        print("  마이그레이션: gate_crossings.crossing_position 컬럼 추가")

    conn.commit()


def init_db():
    conn = get_connection()
    cursor = conn.cursor()

    # 기존 테이블 마이그레이션 (새 컬럼 추가 등)
    _migrate_db(conn)

    cursor.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            display_name TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            description TEXT,
            status TEXT DEFAULT '진행중' CHECK(status IN ('진행중', '완료')),
            start_date TEXT NOT NULL,
            end_date TEXT NOT NULL,
            min_lat REAL NOT NULL,
            max_lat REAL NOT NULL,
            min_lon REAL NOT NULL,
            max_lon REAL NOT NULL,
            resample_minutes INTEGER DEFAULT 5,
            created_by INTEGER REFERENCES users(id),
            data_loaded INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS ais_data (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            mmsi TEXT,
            imo TEXT,
            ship_name TEXT,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            cog REAL,
            sog REAL,
            heading REAL,
            ship_type_code INTEGER,
            nav_status INTEGER,
            ship_length REAL,
            timestamp TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_ais_project ON ais_data(project_id);
        CREATE INDEX IF NOT EXISTS idx_ais_mmsi ON ais_data(project_id, mmsi);
        CREATE INDEX IF NOT EXISTS idx_ais_shiptype ON ais_data(project_id, ship_type_code);
        CREATE INDEX IF NOT EXISTS idx_ais_timestamp ON ais_data(project_id, timestamp);
        CREATE INDEX IF NOT EXISTS idx_ais_length ON ais_data(project_id, ship_length);

        CREATE TABLE IF NOT EXISTS ship_types (
            code INTEGER PRIMARY KEY,
            category TEXT NOT NULL,
            category_kr TEXT NOT NULL,
            description TEXT
        );

        CREATE TABLE IF NOT EXISTS gate_lines (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            start_lat REAL NOT NULL,
            start_lon REAL NOT NULL,
            end_lat REAL NOT NULL,
            end_lon REAL NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS gate_crossings (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            gate_line_id INTEGER NOT NULL REFERENCES gate_lines(id) ON DELETE CASCADE,
            project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            mmsi TEXT,
            ship_name TEXT,
            ship_type_code INTEGER,
            crossing_time TEXT,
            direction TEXT,
            crossing_position REAL
        );

        CREATE INDEX IF NOT EXISTS idx_gate_crossings ON gate_crossings(gate_line_id);

        CREATE TABLE IF NOT EXISTS analysis_polygons (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            coordinates TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_analysis_polygon_project ON analysis_polygons(project_id);

        CREATE TABLE IF NOT EXISTS image_overlays (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            name TEXT NOT NULL,
            file_path TEXT NOT NULL,
            min_lat REAL NOT NULL,
            max_lat REAL NOT NULL,
            min_lon REAL NOT NULL,
            max_lon REAL NOT NULL,
            opacity REAL DEFAULT 0.7,
            visible INTEGER DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_image_overlay_project ON image_overlays(project_id);
    """)

    conn.commit()
    conn.close()


def seed_ship_types():
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("SELECT COUNT(*) FROM ship_types")
    if cursor.fetchone()[0] > 0:
        conn.close()
        return

    ship_types = [
        (20, "WIG", "수면비행선", "Wing in ground"),
        (21, "WIG", "수면비행선", "WIG - Carrying DG, HS, or MP, IMO Hazard A"),
        (22, "WIG", "수면비행선", "WIG - Carrying DG, HS, or MP, IMO Hazard B"),
        (23, "WIG", "수면비행선", "WIG - Carrying DG, HS, or MP, IMO Hazard C"),
        (24, "WIG", "수면비행선", "WIG - Carrying DG, HS, or MP, IMO Hazard D"),
        (29, "WIG", "수면비행선", "WIG - No additional info"),
        (30, "Fishing", "어선", "Fishing vessel"),
        (31, "Towing", "예인선", "Towing"),
        (32, "Towing", "예인선", "Towing (length > 200m or breadth > 25m)"),
        (33, "Dredging", "준설선", "Dredging or underwater ops"),
        (34, "Diving", "잠수작업선", "Diving ops"),
        (35, "Military", "군사작전선", "Military ops"),
        (36, "Sailing", "범선", "Sailing"),
        (37, "Pleasure", "유선", "Pleasure Craft"),
        (40, "HSC", "고속선", "High speed craft"),
        (41, "HSC", "고속선", "HSC - Carrying DG, HS, or MP, IMO Hazard A"),
        (42, "HSC", "고속선", "HSC - Carrying DG, HS, or MP, IMO Hazard B"),
        (43, "HSC", "고속선", "HSC - Carrying DG, HS, or MP, IMO Hazard C"),
        (44, "HSC", "고속선", "HSC - Carrying DG, HS, or MP, IMO Hazard D"),
        (49, "HSC", "고속선", "HSC - No additional info"),
        (50, "Pilot", "도선선", "Pilot Vessel"),
        (51, "SAR", "수색구조선", "Search and Rescue vessel"),
        (52, "Tug", "예인선", "Tug"),
        (53, "Port Tender", "항만서비스선", "Port Tender"),
        (54, "Anti-pollution", "오염방제선", "Anti-pollution equipment"),
        (55, "Law Enforcement", "법집행선", "Law Enforcement"),
        (56, "Local Vessel", "현지선박", "Spare - Local Vessel"),
        (57, "Local Vessel", "현지선박", "Spare - Local Vessel"),
        (58, "Medical", "의료선", "Medical Transport"),
        (59, "Special", "특수선", "Noncombatant ship (RR Resolution No.18)"),
        (60, "Passenger", "여객선", "Passenger ship"),
        (61, "Passenger", "여객선", "Passenger - Carrying DG, HS, or MP, IMO Hazard A"),
        (62, "Passenger", "여객선", "Passenger - Carrying DG, HS, or MP, IMO Hazard B"),
        (63, "Passenger", "여객선", "Passenger - Carrying DG, HS, or MP, IMO Hazard C"),
        (64, "Passenger", "여객선", "Passenger - Carrying DG, HS, or MP, IMO Hazard D"),
        (69, "Passenger", "여객선", "Passenger - No additional info"),
        (70, "Cargo", "화물선", "Cargo ship"),
        (71, "Cargo", "화물선", "Cargo - Carrying DG, HS, or MP, IMO Hazard A"),
        (72, "Cargo", "화물선", "Cargo - Carrying DG, HS, or MP, IMO Hazard B"),
        (73, "Cargo", "화물선", "Cargo - Carrying DG, HS, or MP, IMO Hazard C"),
        (74, "Cargo", "화물선", "Cargo - Carrying DG, HS, or MP, IMO Hazard D"),
        (79, "Cargo", "화물선", "Cargo - No additional info"),
        (80, "Tanker", "유조선", "Tanker"),
        (81, "Tanker", "유조선", "Tanker - Carrying DG, HS, or MP, IMO Hazard A"),
        (82, "Tanker", "유조선", "Tanker - Carrying DG, HS, or MP, IMO Hazard B"),
        (83, "Tanker", "유조선", "Tanker - Carrying DG, HS, or MP, IMO Hazard C"),
        (84, "Tanker", "유조선", "Tanker - Carrying DG, HS, or MP, IMO Hazard D"),
        (89, "Tanker", "유조선", "Tanker - No additional info"),
        (90, "Other", "기타", "Other Type"),
        (91, "Other", "기타", "Other - Carrying DG, HS, or MP, IMO Hazard A"),
        (92, "Other", "기타", "Other - Carrying DG, HS, or MP, IMO Hazard B"),
        (93, "Other", "기타", "Other - Carrying DG, HS, or MP, IMO Hazard C"),
        (94, "Other", "기타", "Other - Carrying DG, HS, or MP, IMO Hazard D"),
        (99, "Other", "기타", "Other - No additional info"),
    ]

    cursor.executemany(
        "INSERT OR IGNORE INTO ship_types (code, category, category_kr, description) VALUES (?, ?, ?, ?)",
        ship_types
    )
    conn.commit()
    conn.close()
