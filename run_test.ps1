cd C:\Users\Lenovo\elevyn.log\backend
$proc = Start-Process -FilePath ".\.venv\Scripts\python.exe" -ArgumentList "-m uvicorn main:app --host 127.0.0.1 --port 8000 --log-level warning" -PassThru
Start-Sleep 5
cd C:\Users\Lenovo\elevyn.log
.\backend\.venv\Scripts\python.exe test_endpoints.py
Stop-Process -Id $proc.Id -Force