"""注册 / 登录 / 登出 / 当前用户。"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import SESSION_COOKIE, get_db, require_user
from app.core.config import get_settings
from app.core.security import hash_password, new_session_token, session_token_hash, verify_password
from app.db.models import Session as UserSession
from app.db.models import User, utcnow_iso

router = APIRouter(prefix="/api/auth", tags=["auth"])

_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=200)
    display_name: str | None = Field(default=None, max_length=120)


class UserOut(BaseModel):
    id: str
    email: str
    display_name: str | None


def _open_session(db: Session, response: Response, user: User, user_agent: str | None) -> None:
    token, token_hash = new_session_token()
    ttl = timedelta(hours=get_settings().session_ttl_hours)
    db.add(
        UserSession(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=(datetime.now(timezone.utc) + ttl).strftime("%Y-%m-%dT%H:%M:%SZ"),
            user_agent=(user_agent or "")[:400] or None,
        )
    )
    db.commit()
    response.set_cookie(
        SESSION_COOKIE,
        token,
        httponly=True,
        samesite="lax",
        max_age=int(ttl.total_seconds()),
        path="/",
        secure=not get_settings().is_dev,
    )


@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def register(
    body: Credentials,
    response: Response,
    db: Session = Depends(get_db),
) -> UserOut:
    email = body.email.strip().lower()
    if not _EMAIL.match(email):
        raise HTTPException(status_code=400, detail="邮箱格式不正确")
    if db.query(User).filter(User.email == email).first() is not None:
        raise HTTPException(status_code=409, detail="该邮箱已注册")
    user = User(
        email=email,
        password_hash=hash_password(body.password),
        display_name=(body.display_name or email.split("@")[0])[:120],
    )
    db.add(user)
    db.commit()
    _open_session(db, response, user, None)
    return UserOut(id=user.id, email=user.email, display_name=user.display_name)


@router.post("/login", response_model=UserOut)
def login(
    body: Credentials,
    response: Response,
    db: Session = Depends(get_db),
) -> UserOut:
    email = body.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if user is None or user.disabled_at is not None or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="邮箱或密码不正确")
    _open_session(db, response, user, None)
    return UserOut(id=user.id, email=user.email, display_name=user.display_name)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
) -> Response:
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        # 服务端也失效，避免客户端 Cookie 残留时仍可用
        db.query(UserSession).filter(
            UserSession.token_hash == session_token_hash(token)
        ).delete(synchronize_session=False)
        db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.status_code = status.HTTP_204_NO_CONTENT
    return response


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(require_user)) -> UserOut:
    return UserOut(id=user.id, email=user.email, display_name=user.display_name)


__all__ = ["router", "session_token_hash", "utcnow_iso"]
