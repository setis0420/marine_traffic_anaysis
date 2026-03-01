# 해상교통안전진단 교통분석 플랫폼

해상교통 AIS 데이터를 기반으로 선박 교통을 분석하는 웹 플랫폼입니다.

## 주요 기능

- **프로젝트 관리**: 분석 프로젝트 생성/관리 (기간, 범위 설정, 진행중/완료 상태)
- **AIS 데이터 수집**: PostgreSQL AIS DB에서 기간/범위 기반 데이터 자동 수집
- **선박 정보 매칭**: 정적 데이터(선명, 선종, IMO) 자동 매칭
- **지도 시각화**: OpenLayers 기반 항적 표시, 선종별 색상 구분
- **선종별 필터링**: AIS 표준 분류(화물선, 유조선, 여객선 등) 체크박스 필터
- **게이트라인 분석**: 지도에서 게이트라인 그리기 → 통과 선박 자동 카운트/방향 분석
- **보고서 생성**: Word(.docx) + PDF 자동 생성 및 다운로드
- **사용자 인증**: 간단한 로그인/로그아웃

## 기술 스택

| 구분 | 기술 |
|------|------|
| Backend | FastAPI + Jinja2 |
| Frontend | Vanilla JS + OpenLayers + Bootstrap 5 + Chart.js |
| Local DB | SQLite |
| AIS Source | PostgreSQL (21번 서버) |
| 보고서 | python-docx (Word) + reportlab (PDF) |

## 프로젝트 구조

```
├── main.py                 # FastAPI 앱 진입점
├── config.py               # 환경 설정 (.env 기반)
├── server_start.bat        # 서버 실행 (Windows)
├── server_start_hidden.vbs # 백그라운드 자동 실행
├── database/
│   ├── local_db.py         # SQLite 초기화 및 연결
│   └── ais_db.py           # PostgreSQL AIS DB 연결
├── routers/
│   ├── auth.py             # 로그인/로그아웃
│   ├── project.py          # 프로젝트 CRUD
│   ├── data.py             # AIS 데이터 API
│   ├── analysis.py         # 게이트라인 분석 API
│   └── report.py           # 보고서 생성/다운로드
├── services/
│   ├── ais_service.py      # AIS 데이터 수집/조회
│   ├── gate_analysis.py    # 게이트라인 통과 분석
│   └── report_generator.py # Word/PDF 보고서 생성
├── templates/              # Jinja2 HTML 템플릿
├── static/
│   ├── css/style.css       # 커스텀 스타일
│   └── js/                 # map.js, gate_line.js, chart.js, project.js
└── requirements.txt
```

## 설치 및 실행

### 1. 의존성 설치
```bash
pip install -r requirements.txt
```

### 2. 환경 설정
`.env.example`을 `.env`로 복사 후 AIS DB 접속 정보 수정:
```bash
cp .env.example .env
```

### 3. 서버 실행
```bash
python main.py
```
또는 Windows에서 `server_start.bat` 더블클릭

### 4. 접속
- 로컬: http://localhost:8090
- 외부: http://203.253.202.159:8090
- 기본 계정: `admin` / `admin`

## AIS DB 구조

- **동적 데이터**: 월별 테이블 `dbYYYYMM` (예: db202401)
  - 컬럼: mmsi, datetime, lat, lon, sog, cog, heading, nav_status
  - lat/lon: 1/10,000,000도 정수, sog/cog: 10배 정수
- **정적 데이터**: 연별 `dbstaticYYYY` (예: dbstatic2024)
  - 컬럼: mmsi, shipname, shiptypecode, imo_num, callsign 등
- 데이터 리샘플링: 5분 간격 적용 (성능 최적화)

## 선종 분류 (AIS 표준)

| 코드 | 카테고리 | 설명 |
|------|---------|------|
| 30 | Fishing | 어선 |
| 31-32 | Towing | 예인선 |
| 40-49 | HSC | 고속선 |
| 52 | Tug | 예인선 |
| 60-69 | Passenger | 여객선 |
| 70-79 | Cargo | 화물선 |
| 80-89 | Tanker | 유조선 |
| 90-99 | Other | 기타 |
