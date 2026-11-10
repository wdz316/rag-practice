"""上传与入库共用的素材字段逻辑（避免两个模块互相 import）。"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Asset, AssetFile, StorageObject

# 完全重复时可以从 keeper 复制的字段：不重复分析，也不重复付费
REUSABLE_FIELDS = (
    "phash",
    "phash_version",
    "quality_score",
    "quality_breakdown",
    "captured_at",
    "captured_local",
    "captured_tz_offset_min",
    "time_source",
    "time_confidence",
    "latitude",
    "longitude",
    "geo_source",
    "geo_confidence",
    "width",
    "height",
    "camera_model",
    "visual_tags",
)

TERMINAL_STATUSES = ("analyzed", "ingested")


def copy_fields(target: Asset, source: Asset) -> None:
    for field_name in REUSABLE_FIELDS:
        setattr(target, field_name, getattr(source, field_name))


def share_derived_files(session: Session, keeper: Asset, asset: Asset) -> None:
    """把 keeper 已生成的派生图挂到重复素材上，并给存储对象加引用。"""
    existing = {
        row.kind
        for row in session.scalars(select(AssetFile).where(AssetFile.asset_id == asset.id))
    }
    for derived in session.scalars(
        select(AssetFile).where(AssetFile.asset_id == keeper.id, AssetFile.kind != "original")
    ):
        if derived.kind in existing:
            continue
        session.add(
            AssetFile(
                asset_id=asset.id,
                kind=derived.kind,
                storage_key=derived.storage_key,
                width=derived.width,
                height=derived.height,
                bytes=derived.bytes,
            )
        )
        shared = session.get(StorageObject, derived.storage_key)
        if shared is not None:
            shared.ref_count += 1
        else:
            session.add(
                StorageObject(
                    key=derived.storage_key,
                    size=derived.bytes or 0,
                    sha256=derived.storage_key.rsplit("/", 1)[-1],
                    ref_count=1,
                )
            )
            session.flush()


def find_keeper(session: Session, asset: Asset) -> Asset | None:
    """同一 trip 内、内容相同、已经处理完成的另一份素材。"""
    return session.scalar(
        select(Asset)
        .where(
            Asset.trip_id == asset.trip_id,
            Asset.file_hash == asset.file_hash,
            Asset.id != asset.id,
            Asset.processing_status.in_(TERMINAL_STATUSES),
            Asset.deleted_at.is_(None),
        )
        .order_by(Asset.is_primary.desc(), Asset.created_at)
        .limit(1)
    )
