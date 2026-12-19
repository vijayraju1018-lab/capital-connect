# capital-connect

## Investor FastAPI backend

The initial Investor FastAPI application is under
`capital-connect-investor/app`. From the repository root, create a local
environment and install its pinned runtime dependency set (Python 3.11+;
Python 3.14 was verified):

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r capital-connect-investor\requirements.txt
```

Run tests from the application directory:

```powershell
Set-Location capital-connect-investor\app
..\..\.venv\Scripts\python.exe -m unittest tests.test_main -v
```

Start the app from the repository root:

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --app-dir capital-connect-investor\app --host 127.0.0.1 --port 8000
```

The health endpoints are `/health/live` and `/health/ready`.

See [HYBRID_BACKEND_INTEGRATION_AUDIT.md](HYBRID_BACKEND_INTEGRATION_AUDIT.md)
for repository and integration status.