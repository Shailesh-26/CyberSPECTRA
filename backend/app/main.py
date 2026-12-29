"""Entry point. Run from the backend folder with:
    uvicorn app.main:app --reload --reload-include .env
"""

import asyncio

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import __version__
from app.api.routes import admin, auth, demo, findings, health, invitations, lens, organisations, policies, records, uploads
from app.core.config import get_settings
from app.core.csrf import CSRFMiddleware
from app.core.errors import install_error_handlers
from app.core.logging import RequestLogMiddleware, setup_logging
from app.core.security_headers import SecurityHeadersMiddleware


def create_app() -> FastAPI:
    settings = get_settings()
    setup_logging()

    if not settings.secret_key or len(settings.secret_key) < 32:
        raise RuntimeError(
            "SECRET_KEY is missing or too short in backend/.env. Generate one with: "
            'python -c "import secrets; print(secrets.token_urlsafe(48))"'
        )

    app = FastAPI(
        title=f"{settings.app_name} API",
        description=settings.app_title,
        version=__version__,
        # The interactive API docs are handy while developing; hidden in production.
        docs_url=None if settings.is_production else "/api/docs",
        redoc_url=None,
        openapi_url=None if settings.is_production else "/api/openapi.json",
    )
    install_error_handlers(app)

    # Middleware runs outermost-last-added: logging -> headers -> CORS -> CSRF -> routes.
    app.add_middleware(CSRFMiddleware, allowed_origins=settings.cors_origin_list)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "X-CSRF-Token"],
    )
    app.add_middleware(SecurityHeadersMiddleware, enable_hsts=settings.is_production)
    app.add_middleware(RequestLogMiddleware)

    @app.get("/", include_in_schema=False)
    def root() -> dict:
        return {
            "name": f"{settings.app_name} API",
            "version": __version__,
            "health": "/api/health",
            "docs": None if settings.is_production else "/api/docs",
        }

    app.include_router(health.router, prefix="/api")
    if not settings.is_production and settings.dev_latency_ms > 0:
        # Development aid: slow down data requests so loading skeletons can be seen and checked.
        delay = min(settings.dev_latency_ms, 5000) / 1000

        @app.middleware("http")
        async def slow_down(request, call_next):  # noqa: ANN001, ANN202
            path = request.url.path
            if request.method == "GET" and path.startswith("/api/v1/") and not path.startswith("/api/v1/auth/"):
                await asyncio.sleep(delay)
            return await call_next(request)

    for router in (auth.router, demo.router, organisations.router, records.router, findings.router, policies.router,
                   uploads.router, lens.router, invitations.router, admin.router):
        app.include_router(router, prefix="/api/v1")
    return app


app = create_app()
