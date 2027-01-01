import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.api.v1.router import api_router
from app.core.config import settings
from app.core.errors import install_error_handlers
from app.core.logging import configure_logging
from app.core.middleware import RequestIdMiddleware, UnhandledExceptionMiddleware
from app.core.rate_limit import install_rate_limiting
from app.core.scheduler import start_scheduler, stop_scheduler
from app.db.session import SessionLocal
from app.features.notifications.jobs import register_notification_jobs
from app.features.payments.jobs import register_payment_jobs

logger = logging.getLogger("karamstay.health")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    try:
        from app.core.property_payments import sync_property_payment_ids_to_db
        with SessionLocal() as db:
            sync_property_payment_ids_to_db(db)
    except Exception as exc:
        logger.warning("Startup property payment sync skipped or failed: %s", exc)

    register_payment_jobs()
    register_notification_jobs()
    start_scheduler()
    yield
    stop_scheduler()


def create_app() -> FastAPI:
    configure_logging()
    is_prod = settings.environment.strip().lower() == "production"
    app = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        lifespan=lifespan,
        docs_url=None if is_prod else "/docs",
        redoc_url=None if is_prod else "/redoc",
        openapi_url=None if is_prod else "/openapi.json",
    )
    install_error_handlers(app)
    install_rate_limiting(app)
    app.add_middleware(UnhandledExceptionMiddleware)
    app.add_middleware(RequestIdMiddleware)

    cors_origins = [str(origin).rstrip("/") for origin in settings.backend_cors_origins]
    if not is_prod:
        local_dev_origins = [
            "http://localhost:8081",
            "http://127.0.0.1:8081",
            "http://localhost:19006",
            "http://127.0.0.1:19006",
            "http://localhost:3000",
        ]
        for dev_origin in local_dev_origins:
            if dev_origin not in cors_origins:
                cors_origins.append(dev_origin)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/healthz", tags=["health"])
    def healthz(response: Response) -> dict[str, str]:
        try:
            with SessionLocal() as db:
                db.execute(text("SELECT 1"))
        except Exception:
            logger.exception("Health check DB ping failed")
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
            return {"status": "unhealthy"}
        return {"status": "ok"}

    app.include_router(api_router, prefix="/api/v1")

    web_dir = Path(__file__).resolve().parent.parent.parent / "web"
    if web_dir.is_dir():
        public_pages = {
            "/": "landing.html",
            "/privacy-policy": "privacy-policy.html",
            "/terms": "terms.html",
            "/refund-policy": "refund-policy.html",
            "/contact": "contact.html",
        }
        for route_path, filename in public_pages.items():
            target_file = web_dir / filename
            if target_file.is_file():

                def _serve_page(file_path: Path = target_file) -> FileResponse:
                    return FileResponse(file_path, media_type="text/html")

                app.add_api_route(
                    route_path,
                    _serve_page,
                    methods=["GET"],
                    include_in_schema=False,
                )

        app.mount("/owner", StaticFiles(directory=str(web_dir), html=True), name="owner")

    return app


app = create_app()
