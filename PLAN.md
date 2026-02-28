# 해상교통안전진단 교통분석 플랫폼 구현 계획

## 기술 스택
- **Backend**: FastAPI + Jinja2 (SSR)
- **Frontend**: Vanilla JS + OpenLayers (지도) + Bootstrap 5 (UI)
- **Local DB**: SQLite (프로젝트별 데이터 저장)
- **AIS Source DB**: PostgreSQL (21번 서버, 접속정보 .env로 관리)
- **보고서**: python-docx (Word) + WeasyPrint/reportlab (PDF)
- **인증**: 간단한 세션 기반 로그인

## 프로젝트 구조
```
maritime_traffic_platform/
├── main.py                    # FastAPI 앱 진입점
├── config.py                  # 설정 관리 (.env 로드)
├── requirements.txt           # 의존성
├── .env.example               # 환경변수 예시
├── database/
│   ├── __init__.py
│   ├── local_db.py            # SQLite 연결 및 테이블 생성
│   └── ais_db.py              # PostgreSQL(AIS) 연결
├── models/
│   ├── __init__.py
│   ├── user.py                # 사용자 모델
│   ├── project.py             # 프로젝트 모델
│   ├── ais_data.py            # AIS 데이터 모델
│   └── ship_type.py           # 선종 분류 모델
├── routers/
│   ├── __init__.py
│   ├── auth.py                # 로그인/로그아웃
│   ├── project.py             # 프로젝트 CRUD
│   ├── data.py                # AIS 데이터 조회/필터링
│   ├── analysis.py            # 분석 기능 (게이트라인 등)
│   └── report.py              # 보고서 생성/다운로드
├── services/
│   ├── __init__.py
│   ├── ais_service.py         # AIS 데이터 수집 서비스
│   ├── ship_type_service.py   # 선종 매칭 서비스
│   ├── gate_analysis.py       # 게이트라인 분석 로직
│   └── report_generator.py    # 보고서 생성 로직
├── static/
│   ├── css/
│   │   └── style.css          # 커스텀 스타일
│   └── js/
│       ├── app.js             # 공통 JS
│       ├── map.js             # OpenLayers 지도 기능
│       ├── project.js         # 프로젝트 관리 JS
│       ├── gate_line.js       # 게이트라인 그리기/분석
│       └── chart.js           # 차트 (Chart.js)
└── templates/
    ├── base.html              # 기본 레이아웃
    ├── login.html             # 로그인
    ├── home.html              # 프로젝트 목록 (홈)
    ├── project_create.html    # 프로젝트 생성 (기간/범위 입력)
    ├── project_detail.html    # 프로젝트 상세 (지도 + 데이터)
    ├── project_settings.html  # 프로젝트 설정
    └── analysis.html          # 분석 결과
```

## DB 스키마 (SQLite)

### users 테이블
- id, username, password_hash, created_at

### projects 테이블
- id, name, description, status (진행중/완료),
- start_date, end_date (분석 기간)
- min_lat, max_lat, min_lon, max_lon (분석 범위)
- created_at, updated_at

### ais_data 테이블 (프로젝트별)
- id, project_id, mmsi, imo, ship_name
- latitude, longitude, cog, sog, heading
- ship_type_code, timestamp
- nav_status

### ship_types 테이블 (선종 분류 마스터)
- code, category, sub_category, description_kr, description_en

### gate_lines 테이블
- id, project_id, name
- start_lat, start_lon, end_lat, end_lon
- created_at

### gate_crossings 테이블
- id, gate_line_id, mmsi, ship_name, ship_type_code
- crossing_time, direction

## 선종 분류 (AIS 표준)
| 코드 범위 | 카테고리 | 설명 |
|-----------|---------|------|
| 20-29 | WIG | 수면비행선 |
| 30 | 어선 | Fishing |
| 31-32 | 예인선 | Towing |
| 33 | 준설선 | Dredging |
| 34 | 잠수작업선 | Diving |
| 35 | 군사작전선 | Military |
| 36 | 범선 | Sailing |
| 37 | 유선 | Pleasure |
| 40-49 | 고속선 | HSC |
| 50 | 도선선 | Pilot |
| 51 | 수색구조선 | SAR |
| 52 | 예인선 | Tug |
| 53 | 항만서비스선 | Port Tender |
| 55 | 법집행선 | Law Enforcement |
| 60-69 | 여객선 | Passenger |
| 70-79 | 화물선 | Cargo |
| 80-89 | 유조선 | Tanker |
| 90-99 | 기타 | Other |

## 구현 단계 (총 8단계)

### 1단계: 프로젝트 초기화 및 기본 구조
- FastAPI 앱 생성, 디렉토리 구조 세팅
- requirements.txt, .env.example 생성
- SQLite DB 초기화 및 테이블 생성
- 기본 Jinja2 레이아웃 (base.html)

### 2단계: 인증 시스템
- 간단한 로그인/로그아웃 (세션 기반)
- 기본 사용자 생성 (admin/admin)
- 로그인 페이지 UI

### 3단계: 프로젝트 관리
- 프로젝트 CRUD (생성, 목록, 상세, 설정)
- 프로젝트 생성 시 기간/범위 입력 (날짜 + 지도에서 영역 선택)
- 프로젝트 상태 관리 (진행중/완료)
- 홈 화면 프로젝트 목록

### 4단계: AIS 데이터 수집
- PostgreSQL(21번) 연결 설정
- 프로젝트 생성 시 AIS 데이터 가져오기 (기간 + 범위)
- 선박정보 매칭 및 선종 분류
- SQLite에 프로젝트별 데이터 저장

### 5단계: 데이터 시각화
- OpenLayers 지도에 항적 표시
- 선종별 필터링 (체크박스)
- 선박 목록 테이블 (정렬, 검색)
- 기본 통계 (선종별 척수, 항적 수 등)

### 6단계: 게이트라인 분석
- 지도에서 게이트라인 그리기 (두 점 클릭)
- 게이트라인 통과 선박 자동 카운트
- 통과 방향 분석
- 시간대별/선종별 통계

### 7단계: 보고서 생성
- Word (.docx) 보고서 템플릿
- PDF 변환
- 분석 결과 자동 포함 (차트, 통계, 지도 캡처)
- 다운로드 기능

### 8단계: 마무리
- UI 다듬기, 반응형
- 에러 처리
- 초기 데이터 및 기본 설정
