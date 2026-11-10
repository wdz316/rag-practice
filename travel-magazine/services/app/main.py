"""FastAPI 入口。唯一允许直连数据库的进程之一（另一个是 worker）。"""

from __future__ import annotations

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import assets, auth, magazines, trips
from app.core.config import get_settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

settings = get_settings()

app = FastAPI(title="Travel Magazine API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.public_web_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(trips.router)
app.include_router(assets.router)
app.include_router(magazines.router)


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "env": settings.app_env,
        "ai_provider": settings.ai_provider,
        "ai_budget_usd": settings.ai_monthly_budget_usd,
        "storage_driver": settings.storage_driver,
    }
