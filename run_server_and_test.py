import asyncio
import subprocess
import sys
import time
import httpx
import os


async def test_endpoints():
    """Test the new endpoints."""
    async with httpx.AsyncClient(base_url="http://127.0.0.1:8000", timeout=10.0) as client:
        # Test existing endpoints first
        try:
            r = await client.get("/api/health")
            print(f"GET /api/health: {r.status_code}")
        except Exception as e:
            print(f"GET /api/health failed: {e}")

        # Test new endpoints
        test_cases = [
            ("GET /api/cases", "/api/cases"),
            ("GET /api/reports", "/api/reports"),
            ("GET /api/audit-chain/verify", "/api/audit-chain/verify"),
            ("GET /api/automation/schedules", "/api/automation/schedules"),
            ("GET /api/prompts", "/api/prompts"),
            ("GET /api/webhooks/endpoints", "/api/webhooks/endpoints"),
            ("GET /api/plugins", "/api/plugins"),
            ("GET /api/backup-records", "/api/backup-records"),
        ]

        for name, path in test_cases:
            try:
                r = await client.get(path)
                print(f"{name}: {r.status_code} - {r.json()}")
            except Exception as e:
                print(f"{name} failed: {e}")


async def main():
    # Start the server
    os.chdir(r"C:\Users\Lenovo\elevyn.log\backend")
    proc = subprocess.Popen([
        sys.executable, "-m", "uvicorn", "main:app",
        "--host", "127.0.0.1", "--port", "8000",
        "--log-level", "warning"
    ])
    
    try:
        # Wait for server to start
        print("Waiting for server to start...")
        await asyncio.sleep(5)
        
        print("Testing endpoints...")
        await test_endpoints()
    finally:
        proc.terminate()
        try:
            await asyncio.wait_for(asyncio.get_event_loop().run_in_executor(None, proc.wait), timeout=5)
        except:
            proc.kill()


if __name__ == "__main__":
    asyncio.run(main())