"""集中配置：唯一真源。所有阈值、密钥、路径都从这里来，业务代码禁止硬编码。"""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

SERVICES_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = SERVICES_ROOT.parent


def _load_dotenv(path: Path) -> None:
    """极简 .env 读取：不覆盖已存在的环境变量，不引入额外依赖。"""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


_load_dotenv(PROJECT_ROOT / ".env")


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def _env_path(name: str, default: Path) -> Path:
    raw = _env(name)
    if not raw:
        return default
    path = Path(raw)
    return path if path.is_absolute() else (PROJECT_ROOT / path)


@dataclass(frozen=True)
class Settings:
    app_env: str
    database_url: str
    storage_driver: str
    storage_root: Path
    public_web_origin: str
    api_origin: str
    session_secret: str
    internal_hmac_secret: str
    session_ttl_hours: int
    max_upload_bytes: int
    allowed_image_mimes: frozenset[str]
    allowed_video_mimes: frozenset[str]
    thumb_sizes: tuple[int, ...]
    ffmpeg_path: str
    ai_provider: str
    ai_model: str
    ai_monthly_budget_usd: float
    asset_url_ttl_seconds: int

    @property
    def is_dev(self) -> bool:
        return self.app_env == "dev"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    data_dir = PROJECT_ROOT / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    return Settings(
        app_env=_env("APP_ENV", "dev"),
        database_url=_env("DATABASE_URL", f"sqlite:///{(data_dir / 'app.db').as_posix()}"),
        storage_driver=_env("STORAGE_DRIVER", "localfs"),
        storage_root=_env_path("STORAGE_ROOT", PROJECT_ROOT / "storage"),
        public_web_origin=_env("PUBLIC_WEB_ORIGIN", "http://localhost:3000"),
        api_origin=_env("API_ORIGIN", "http://localhost:8000"),
        session_secret=_env("SESSION_SECRET", "dev-session-secret-change-me"),
        internal_hmac_secret=_env("INTERNAL_HMAC_SECRET", "dev-internal-secret-change-me"),
        session_ttl_hours=int(_env("SESSION_TTL_HOURS", "336")),
        max_upload_bytes=int(_env("MAX_UPLOAD_BYTES", str(5 * 1024**3))),
        allowed_image_mimes=frozenset({"image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"}),
        allowed_video_mimes=frozenset({"video/mp4", "video/quicktime"}),
        thumb_sizes=(320, 1024, 2048),
        ffmpeg_path=_env("FFMPEG_PATH"),
        ai_provider=_env("AI_PROVIDER", "mock"),
        ai_model=_env("AI_MODEL"),
        ai_monthly_budget_usd=float(_env("AI_MONTHLY_BUDGET_USD", "0")),
        asset_url_ttl_seconds=int(_env("ASSET_URL_TTL_SECONDS", "900")),
    )


def reset_settings_cache() -> None:
    """仅供测试：环境变量改动后重新加载。"""
    get_settings.cache_clear()
