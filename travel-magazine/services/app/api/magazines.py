"""杂志：生成、读取、渲染数据。"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_user, signed_asset_path
from app.cluster.segment import cluster_trip
from app.compose.magazine import compose_magazine
from app.db.models import Asset, AssetFile, MagazineDocument, MagazinePage, Trip, User
from app.services.trips import TripNotFound, get_trip

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["magazine"])

# 杂志正文用大图；网格用小图
IMAGE_KIND_BY_SLOT = {"thumb_2048": "thumb_2048", "thumb_1024": "thumb_1024"}


class GenerateRequest(BaseModel):
    # 不能用 copy 作字段名：会和 BaseModel.copy 冲突
    writing: dict | None = None
    template_id: str | None = None


def _image_map(session: Session, wanted: dict[str, str]) -> dict[str, dict]:
    """wanted: {asset_id: 需要的规格}。

    大图（封面/满版/半版）用 thumb_2048，网格用 thumb_1024；统一走 JPEG，
    因为 WebP 被 Chrome 打进 PDF 时会无损重编码，体积涨一个数量级。
    """
    if not wanted:
        return {}
    files: dict[str, dict[str, AssetFile]] = {}
    for row in session.scalars(select(AssetFile).where(AssetFile.asset_id.in_(set(wanted)))):
        files.setdefault(row.asset_id, {})[row.kind] = row

    images: dict[str, dict] = {}
    for asset_id, preferred in wanted.items():
        kinds = files.get(asset_id, {})
        kind = preferred if preferred in kinds else ("thumb_1024" if "thumb_1024" in kinds else None)
        if kind is None:
            continue
        row = kinds[kind]
        images[asset_id] = {
            "url": signed_asset_path(asset_id, kind, fmt="jpg"),
            "width": row.width,
            "height": row.height,
        }
    return images


def document_payload(session: Session, document: MagazineDocument) -> dict:
    pages = list(
        session.scalars(
            select(MagazinePage)
            .where(MagazinePage.document_id == document.id)
            .order_by(MagazinePage.page_index)
        )
    )
    wanted: dict[str, str] = {}

    def want(asset_id: str, kind: str) -> None:
        # 同一张图可能既做满版又进网格，取更大的那个规格
        if wanted.get(asset_id) != "thumb_2048":
            wanted[asset_id] = kind

    for page in pages:
        for block in page.blocks or []:
            if block.get("assetId"):
                slot = block.get("slot")
                want(block["assetId"], "thumb_2048" if slot in ("hero", "full", "half") else "thumb_1024")
            for asset_id in block.get("assetIds") or []:
                want(asset_id, "thumb_1024")

    return {
        "id": document.id,
        "trip_id": document.trip_id,
        "template_id": document.template_id,
        "status": document.status,
        "page_count": document.page_count,
        "theme": document.theme,
        "pages": [
            {
                "index": page.page_index,
                "page_type": page.page_type,
                "blocks": page.blocks,
                "event_ids": page.event_ids,
            }
            for page in pages
        ],
        "images": _image_map(session, wanted),
    }


@router.post("/trips/{trip_id}/generate")
def generate(
    trip_id: str,
    body: GenerateRequest | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_user),
) -> dict:
    try:
        trip = get_trip(db, user.id, trip_id)
    except TripNotFound:
        raise HTTPException(status_code=404, detail="旅行不存在") from None

    body = body or GenerateRequest()
    try:
        stats = cluster_trip(db, trip)
        document = compose_magazine(
            db, trip, copy=body.writing, template_id=body.template_id or "editorial-serif"
        )
        db.commit()
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(exc)) from None

    return {"document_id": document.id, "page_count": document.page_count, "cluster": stats}


@router.get("/magazines/{document_id}")
def get_document(
    document_id: str, db: Session = Depends(get_db), user: User = Depends(require_user)
) -> dict:
    document = db.get(MagazineDocument, document_id)
    if document is None:
        raise HTTPException(status_code=404, detail="杂志不存在")
    # 归属校验：文档必须属于当前用户的旅行，越权一律按不存在处理
    owned = db.get(Trip, document.trip_id)
    if owned is None or owned.user_id != user.id:
        raise HTTPException(status_code=404, detail="杂志不存在")
    return document_payload(db, document)


@router.get("/trips/{trip_id}/events")
def list_events(
    trip_id: str, db: Session = Depends(get_db), user: User = Depends(require_user)
) -> dict:
    from app.db.models import Event

    try:
        trip = get_trip(db, user.id, trip_id)
    except TripNotFound:
        raise HTTPException(status_code=404, detail="旅行不存在") from None

    events = list(
        db.scalars(select(Event).where(Event.trip_id == trip.id).order_by(Event.sort_key))
    )
    return {
        "total": len(events),
        "items": [
            {
                "id": event.id,
                "day_id": event.day_id,
                "title": event.title,
                "start_time": event.start_time,
                "end_time": event.end_time,
                "location_name": event.location_name,
                "confidence": event.classification_confidence,
                "needs_review": bool(event.needs_review),
            }
            for event in events
        ],
    }
