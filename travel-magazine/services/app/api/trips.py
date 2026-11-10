"""旅行项目：创建、列表、摘要、素材上传与列表。"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_user
from app.api.serializers import asset_dtos
from app.core.config import get_settings
from app.db.models import Asset, Trip, User
from app.ingest.mime import UnsupportedFileType
from app.services.trips import (
    TripNotFound,
    create_trip,
    get_trip,
    list_trips,
    trip_summary,
)
from app.services.uploads import UploadTooLarge, store_upload, temp_upload

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/trips", tags=["trips"])


class TripCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    timezone: str | None = Field(default=None, max_length=64)


class TripOut(BaseModel):
    id: str
    title: str
    status: str
    timezone: str | None
    created_at: str
    summary: dict


def _trip_out(db: Session, trip: Trip) -> TripOut:
    return TripOut(
        id=trip.id,
        title=trip.title,
        status=trip.status,
        timezone=trip.timezone,
        created_at=trip.created_at,
        summary=trip_summary(db, trip),
    )


@router.get("", response_model=list[TripOut])
def list_my_trips(db: Session = Depends(get_db), user: User = Depends(require_user)) -> list[TripOut]:
    return [_trip_out(db, trip) for trip in list_trips(db, user.id)]


@router.post("", response_model=TripOut, status_code=status.HTTP_201_CREATED)
def create(
    body: TripCreate, db: Session = Depends(get_db), user: User = Depends(require_user)
) -> TripOut:
    trip = create_trip(db, user.id, body.title, body.timezone)
    db.commit()
    return TripOut(
        id=trip.id,
        title=trip.title,
        status=trip.status,
        timezone=trip.timezone,
        created_at=trip.created_at,
        summary=trip_summary(db, trip),
    )


@router.get("/{trip_id}", response_model=TripOut)
def detail(
    trip_id: str, db: Session = Depends(get_db), user: User = Depends(require_user)
) -> TripOut:
    try:
        trip = get_trip(db, user.id, trip_id)
    except TripNotFound:
        raise HTTPException(status_code=404, detail="旅行不存在") from None
    return TripOut(
        id=trip.id,
        title=trip.title,
        status=trip.status,
        timezone=trip.timezone,
        created_at=trip.created_at,
        summary=trip_summary(db, trip),
    )


@router.post("/{trip_id}/assets", status_code=status.HTTP_201_CREATED)
def upload_asset(
    trip_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
) -> dict:
    try:
        trip = get_trip(db, user.id, trip_id)
    except TripNotFound:
        raise HTTPException(status_code=404, detail="旅行不存在") from None

    try:
        with temp_upload(file.file) as temp_path:
            asset = store_upload(
                db,
                trip,
                temp_path,
                file.filename or "unnamed",
                get_settings().max_upload_bytes,
            )
            db.commit()
    except UnsupportedFileType as exc:
        db.rollback()
        raise HTTPException(status_code=415, detail=str(exc)) from None
    except UploadTooLarge as exc:
        db.rollback()
        raise HTTPException(status_code=413, detail=str(exc)) from None
    except Exception:
        db.rollback()
        log.exception("上传处理失败")
        raise HTTPException(status_code=500, detail="上传处理失败") from None

    return asset_dtos(db, [asset])[0]


@router.get("/{trip_id}/assets")
def list_assets(
    trip_id: str,
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
) -> dict:
    try:
        trip = get_trip(db, user.id, trip_id)
    except TripNotFound:
        raise HTTPException(status_code=404, detail="旅行不存在") from None

    total = db.query(Asset).filter(Asset.trip_id == trip.id, Asset.deleted_at.is_(None)).count()
    assets = list(
        db.scalars(
            select(Asset)
            .where(Asset.trip_id == trip.id, Asset.deleted_at.is_(None))
            # 时间未知的排最后（NULL 天然排前，这里显式纠正）
            .order_by(Asset.captured_at.is_(None), Asset.captured_at, Asset.created_at)
            .limit(limit)
            .offset(offset)
        )
    )
    return {"total": total, "items": asset_dtos(db, assets), "summary": trip_summary(db, trip)}
