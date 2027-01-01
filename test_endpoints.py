import asyncio
import httpx


async def test_endpoints():
    async with httpx.AsyncClient(base_url="http://127.0.0.1:8000", timeout=10.0) as client:
        # Test existing endpoints first
        try:
            r = await client.get("/api/health")
            print(f"GET /api/health: {r.status_code}")
        except Exception as e:
            print(f"GET /api/health failed: {e}")

        # Test new endpoints
        try:
            r = await client.get("/api/cases")
            print(f"GET /api/cases: {r.status_code} - {r.json()}")
        except Exception as e:
            print(f"GET /api/cases failed: {e}")

        try:
            r = await client.get("/api/reports")
            print(f"GET /api/reports: {r.status_code} - {r.json()}")
        except Exception as e:
            print(f"GET /api/reports failed: {e}")

        try:
            r = await client.get("/api/audit-chain/verify")
            print(f"GET /api/audit-chain/verify: {r.status_code} - {r.json()}")
        except Exception as e:
            print(f"GET /api/audit-chain/verify failed: {e}")

        try:
            r = await client.get("/api/automation/schedules")
            print(f"GET /api/automation/schedules: {r.status_code} - {r.json()}")
        except Exception as e:
            print(f"GET /api/automation/schedules failed: {e}")

        try:
            r = await client.get("/api/prompts")
            print(f"GET /api/prompts: {r.status_code} - {r.json()}")
        except Exception as e:
            print(f"GET /api/prompts failed: {e}")

        try:
            r = await client.get("/api/webhooks/endpoints")
            print(f"GET /api/webhooks/endpoints: {r.status_code} - {r.json()}")
        except Exception as e:
            print(f"GET /api/webhooks/endpoints failed: {e}")

        try:
            r = await client.get("/api/plugins")
            print(f"GET /api/plugins: {r.status_code} - {r.json()}")
        except Exception as e:
            print(f"GET /api/plugins failed: {e}")

        try:
            r = await client.get("/api/backup-records")
            print(f"GET /api/backup-records: {r.status_code} - {r.json()}")
        except Exception as e:
            print(f"GET /api/backup-records failed: {e}")


if __name__ == "__main__":
    asyncio.run(test_endpoints())