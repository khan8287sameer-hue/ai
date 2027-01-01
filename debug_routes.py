import sys
sys.path.insert(0, r'C:\Users\Lenovo\elevyn.log\backend')

from app.api.health import router as health_router
from fastapi import FastAPI

test_app = FastAPI()
test_app.include_router(health_router, prefix='/api')

print('test_app.router.routes:')
for r in test_app.router.routes:
    path = getattr(r, 'path', 'NO PATH')
    print(f'  {type(r).__name__}: {path}')
    if hasattr(r, 'routes'):
        for sr in r.routes:
            sr_path = getattr(sr, 'path', 'NO PATH')
            print(f'    {type(sr).__name__}: {sr_path}')
            if hasattr(sr, 'routes'):
                for ssr in sr.routes:
                    ssr_path = getattr(ssr, 'path', 'NO PATH')
                    print(f'      {type(ssr).__name__}: {ssr_path}')
    # Check _IncludedRouter attributes
    if 'IncludedRouter' in type(r).__name__:
        print(f'    Attributes: {[a for a in dir(r) if not a.startswith("_")]}')
        if hasattr(r, 'original_router'):
            print(f'    original_router: {r.original_router}')
            for ir in r.original_router.routes:
                print(f'      {type(ir).__name__}: {getattr(ir, "path", "NO PATH")}')