"""Trip 业务编排。阶段 0 只做：创建 / 列表 / 详情 / 素材摘要。"""

from __future__ import annotations

import hashlib
import json

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import (
    Asset,
    AssetGroup,
    Job,
    Trip,
    utcnow_iso,
)
from app.cluster.config import default_config_dict


class TripNotFound(LookupError):
    pass


def create_trip(session: Session, user_id: str, title: str, timezone: str | None) -> Trip:
    trip = Trip(
        user_id=user_id,
        title=title.strip()[:200],
        timezone=timezone or None,
        timezone_source="user" if timezone else None,
        status="draft",
        cluster_config=default_config_dict(),
        cluster_config_version=default_config_dict()["version"],
    )
    session.add(trip)
    session.flush()
    return trip


def get_trip(session: Session, user_id: str, trip_id: str) -> Trip:
    trip = session.get(Trip, trip_id)
    # 越权统一按「不存在」处理，不泄露资源存在性
    if trip is None or trip.user_id != user_id or trip.deleted_at is not None:
        raise TripNotFound(trip_id)
    return trip


def list_trips(session: Session, user_id: str) -> list[Trip]:
    return list(
        session.scalars(
            select(Trip)
            .where(Trip.user_id == user_id, Trip.deleted_at.is_(None))
            .order_by(Trip.created_at.desc())
        )
    )


def trip_summary(session: Session, trip: Trip) -> dict:
    """PRD §2.2 要求的一屏摘要：不需要用户逐张检查。"""
    total = session.scalar(
        select(func.count(Asset.id)).where(Asset.trip_id == trip.id, Asset.deleted_at.is_(None))
    ) or 0
    images = session.scalar(
        select(func.count(Asset.id)).where(
            Asset.trip_id == trip.id, Asset.file_type == "image", Asset.deleted_at.is_(None)
        )
    ) or 0
    videos = total - images
    # 「没有可靠拍摄时间」= captured_at 为空，而不是某个来源标签
    no_time = session.scalar(
        select(func.count(Asset.id)).where(
            Asset.trip_id == trip.id, Asset.captured_at.is_(None), Asset.deleted_at.is_(None)
        )
    ) or 0
    no_gps = session.scalar(
        select(func.count(Asset.id)).where(
            Asset.trip_id == trip.id, Asset.latitude.is_(None), Asset.deleted_at.is_(None)
        )
    ) or 0
    # 只有这三态算「还在处理」；ingested 是视频无 ffmpeg 时的终态，analyzed 是完成态
    processing = session.scalar(
        select(func.count(Asset.id)).where(
            Asset.trip_id == trip.id,
            Asset.processing_status.in_(["uploaded", "ingesting", "analyzing"]),
            Asset.deleted_at.is_(None),
        )
    ) or 0
    failed = session.scalar(
        select(func.count(Asset.id)).where(
            Asset.trip_id == trip.id, Asset.processing_status == "failed"
        )
    ) or 0
    duplicate_groups = session.scalar(
        select(func.count(AssetGroup.id)).where(
            AssetGroup.trip_id == trip.id, AssetGroup.kind == "exact"
        )
    ) or 0
    similar_groups = session.scalar(
        select(func.count(AssetGroup.id)).where(
            AssetGroup.trip_id == trip.id, AssetGroup.kind == "similar"
        )
    ) or 0
    dates = [
        value
        for value in (
            session.scalars(
                select(Asset.captured_local).where(
                    Asset.trip_id == trip.id, Asset.captured_local.is_not(None)
                )
            )
        )
        if value
    ]
    day_count = len({value[:10] for value in dates})

    return {
        "trip_id": trip.id,
        "title": trip.title,
        "status": trip.status,
        "timezone": trip.timezone,
        "assets": total,
        "images": images,
        "videos": videos,
        "duplicate_groups": duplicate_groups,
        "similar_groups": similar_groups,
        "no_time": no_time,
        "no_gps": no_gps,
        "processing": processing,
        "failed": failed,
        "days": day_count,
        "start_date": trip.start_date or (min(dates)[:10] if dates else None),
        "end_date": trip.end_date or (max(dates)[:10] if dates else None),
    }


def enqueue_job(
    session: Session,
    trip_id: str | None,
    job_type: str,
    payload: dict,
    priority: int = 100,
) -> Job | None:
    payload_text = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    payload_hash = hashlib.sha256(payload_text.encode()).hexdigest()
    existing = session.scalar(
        select(Job).where(Job.trip_id == trip_id, Job.type == job_type, Job.payload_hash == payload_hash)
    )
    if existing is not None:
        if existing.status in ("failed", "canceled"):
            existing.status = "queued"
            existing.attempts = 0
            existing.run_after = utcnow_iso()
            session.flush()
        return existing
    job = Job(
        trip_id=trip_id,
        type=job_type,
        payload=payload,
        payload_hash=payload_hash,
        priority=priority,
        run_after=utcnow_iso(),
    )
    session.add(job)
    session.flush()
    return job
