@echo off
chcp 65001 >nul
echo ============================================
echo   해상교통안전진단 교통분석 플랫폼 시작
echo   http://203.253.202.159:8090
echo   기본 계정: admin / admin
echo ============================================

cd /d "K:\coding_project\해상교통안전진단_교통분석 플랫폼"
C:\Python313\python.exe -c "import uvicorn; from main import app; uvicorn.run(app, host='0.0.0.0', port=8090)"

pause
