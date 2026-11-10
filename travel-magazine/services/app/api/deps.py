"""API 依赖：数据库会话、当前用户、素材能力签名 URL。"""

from __future__ import annotations

import time

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session as OrmSession

from app.core.config import get_settings
from app.core.db import db_session
from app.core.security import session_token_hash, sign_capability, verify_capability
from app.db.models import Session as UserSession
from app.db.models import User, utcnow_iso

SESSION_COOKIE = "tm_session"


def get_db() -> OrmSession:
    yield from db_session()


def optional_user(request: Request, db: OrmSession = Depends(get_db)) -> User | None:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None
    row = db.query(UserSession).filter(UserSession.token_hash == session_token_hash(token)).first()
    if row is None or row.expires_at <= utcnow_iso():
        return None
    user = db.get(User, row.user_id)
    if user is None or user.disabled_at is not None:
        return None
    return user


def require_user(user: User | None = Depends(optional_user)) -> User:
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="未登录")
    return user


# ---------------------------------------------------------------- 素材能力签名
# 图片走签名 URL 而不是 Cookie：跨端口 <img> 请求更稳，也为阶段 4 的分享页复用同一套机制。


def _capability_payload(asset_id: str, kind: str, fmt: str, expires: int) -> str:
    return f"asset:{asset_id}:{kind}:{fmt}:{expires}"


def signed_asset_path(asset_id: str, kind: str, fmt: str = "webp") -> str:
    settings = get_settings()
    expires = int(time.time()) + settings.asset_url_ttl_seconds
    payload = _capability_payload(asset_id, kind, fmt, expires)
    signature = sign_capability(payload, settings.internal_hmac_secret)
    return f"/api/assets/{asset_id}/file?kind={kind}&fmt={fmt}&exp={expires}&sig={signature}"


def verify_asset_capability(asset_id: str, kind: str, fmt: str, expires: int, signature: str) -> bool:
    if expires < int(time.time()):
        return False
    payload = _capability_payload(asset_id, kind, fmt, expires)
    return verify_capability(payload, signature, get_settings().internal_hmac_secret)
