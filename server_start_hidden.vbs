Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "K:\coding_project\해상교통안전진단_교통분석 플랫폼"
WshShell.Run "cmd /c C:\Python313\python.exe -c ""import uvicorn; from main import app; uvicorn.run(app, host='0.0.0.0', port=8090)""", 0, False
