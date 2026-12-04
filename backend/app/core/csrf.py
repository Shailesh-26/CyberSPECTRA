"""CSRF protection (double-submit cookie) and an Origin check on every state-changing request.

The website reads the cs_csrf cookie and sends the same value in the X-CSRF-Token header.
Another site can make the browser send our cookies, but it cannot read them, so it cannot copy the value.
"""

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.security import tokens_match

CSRF_COOKIE = "cs_csrf"
CSRF_HEADER = "X-CSRF-Token"
UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


class CSRFMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, allowed_origins: list[str]) -> None:
        super().__init__(app)
        self.allowed_origins = set(allowed_origins)

    async def dispatch(self, request: Request, call_next) -> Response:
        if request.method in UNSAFE_METHODS and request.url.path.startswith("/api/"):
            origin = request.headers.get("origin")
            if origin and origin not in self.allowed_origins:
                return JSONResponse({"detail": "Request blocked: unknown origin."}, status_code=403)
            if not tokens_match(request.cookies.get(CSRF_COOKIE), request.headers.get(CSRF_HEADER)):
                return JSONResponse(
                    {"detail": "Security check failed. Reload the page and try again."}, status_code=403
                )
        return await call_next(request)
