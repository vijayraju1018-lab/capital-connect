import json
import logging
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse


logger = logging.getLogger("capital_connect")
logger.setLevel(logging.INFO)

if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(handler)


def _structured_log(event: str, **fields: object) -> None:
    logger.info(json.dumps({
        "event": event,
        "service": "capital-connect-investor",
        **fields,
    }, default=str))


app = FastAPI(
    title="Capital Connect Investor Backend",
    description="Backend API for investors",
    version="1.0.0"
)


@app.middleware("http")
async def structured_request_logging(request: Request, call_next):
    request_id = request.headers.get("x-request-id", str(uuid.uuid4()))
    started_at = time.perf_counter()

    try:
        response = await call_next(request)
    except Exception:
        duration_ms = round((time.perf_counter() - started_at) * 1000, 2)
        _structured_log(
            "http_request_failed",
            request_id=request_id,
            method=request.method,
            path=request.url.path,
            duration_ms=duration_ms,
        )
        raise

    duration_ms = round((time.perf_counter() - started_at) * 1000, 2)
    response.headers["x-request-id"] = request_id
    _structured_log(
        "http_request",
        request_id=request_id,
        method=request.method,
        path=request.url.path,
        status_code=response.status_code,
        duration_ms=duration_ms,
    )
    return response


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = request.headers.get("x-request-id", str(uuid.uuid4()))
    _structured_log(
        "unhandled_exception",
        request_id=request_id,
        method=request.method,
        path=request.url.path,
        error_type=type(exc).__name__,
    )
    return JSONResponse(
        status_code=500,
        headers={"x-request-id": request_id},
        content={
            "success": False,
            "error": "INTERNAL_SERVER_ERROR",
            "message": "An unexpected error occurred.",
            "request_id": request_id,
        },
    )


@app.get("/")
def home():
    return {
        "message": "Capital Connect Investor Backend",
        "status": "Running"
    }


@app.get("/investor/dashboard")
def investor_dashboard():
    return {
        "message": "Welcome to Investor Dashboard",
        "total_businesses": 100,
        "saved_businesses": 0,
        "active_proposals": 0
    }


@app.get("/health/live")
def health_live():
    return {"status": "alive"}


@app.get("/health/ready")
def health_ready():
    dependencies = {
        "database": "not_configured",
        "authentication": "not_configured",
    }
    return JSONResponse(
        status_code=503,
        content={
            "status": "not_ready",
            "dependencies": dependencies,
        },
    )
