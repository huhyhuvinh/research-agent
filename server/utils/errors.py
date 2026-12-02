from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from agent.rate_limit import DailyRateLimitError


async def handle_http_exception(request: Request, exc: StarletteHTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": str(exc.detail)},
        headers=getattr(exc, "headers", None),  # keeps WWW-Authenticate on 401
    )


async def handle_validation_error(request: Request, exc: RequestValidationError):
    errors = [
        {
            "field": ".".join(str(p) for p in e["loc"] if p != "body"),
            "message": e["msg"],
        }
        for e in exc.errors()
    ]
    first = errors[0]
    return JSONResponse(
        status_code=422,
        content={
            "detail": f'{first["field"]}: {first["message"]}' if first["field"] else first["message"],
            "errors": errors,
        },
    )


async def handle_daily_rate_limit(request: Request, exc: DailyRateLimitError):
    headers = {}
    if exc.wait_seconds is not None:
        headers["Retry-After"] = str(int(exc.wait_seconds))

    return JSONResponse(
        status_code=429,
        content={
            "detail": f"Daily rate limit exceeded in '{exc.node}'",
            "wait_seconds": exc.wait_seconds,
        },
        headers=headers,
    )


def register_exception_handlers(app: FastAPI) -> None:
    app.add_exception_handler(StarletteHTTPException, handle_http_exception)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(DailyRateLimitError, handle_daily_rate_limit)
