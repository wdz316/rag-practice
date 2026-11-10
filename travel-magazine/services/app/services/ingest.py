"""素材入库编排：一个素材的完整 ingest 步骤。

每一步都幂等，可重跑；失败只影响该素材（PRD §7 失败不扩散）。
"""

from __future__ import annotations

import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.storage import ObjectStore, get_store
from app.db.models import Asset, AssetFile, StorageObject, Trip, utcnow_iso
from app.ingest import phash as phash_mod
from app.ingest import quality as quality_mod
from app.ingest import thumbnails
from app.ingest.exif import read_capture_meta
from app.ingest.hashing import sha256_stream
from app.services.shared import TERMINAL_STATUSES, copy_fields, find_keeper, share_derived_files

log = logging.getLogger(__name__)


class IngestError(RuntimeError):
    pass


def ensure_storage_object(session: Session, key: str, size: int, sha256: str) -> StorageObject:
    # no_autoflush：避免查询触发插入尚未满足外键的 asset_files 行
    with session.no_autoflush:
        obj = session.get(StorageObject, key)
    if obj is None:
        obj = StorageObject(key=key, size=size, sha256=sha256, ref_count=0)
        session.add(obj)
        # asset_files.storage_key 是外键，必须先落库再插引用行
        session.flush()
    obj.ref_count += 1
    return obj


def _original_key(session: Session, asset: Asset) -> str:
    row = session.scalar(
        select(AssetFile).where(AssetFile.asset_id == asset.id, AssetFile.kind == "original")
    )
    if row is None:
        raise IngestError(f"素材 {asset.id} 缺少原文件记录")
    return row.storage_key


def ingest_asset(session: Session, asset_id: str) -> dict:
    asset = session.get(Asset, asset_id)
    if asset is None:
        raise IngestError(f"素材不存在: {asset_id}")

    if asset.processing_status in TERMINAL_STATUSES:
        # 幂等：任务重放不应重复计算
        return _summary(asset, skipped=True)

    if asset.is_primary == 0:
        keeper = find_keeper(session, asset)
        if keeper is not None:
            # 内容完全相同：复用 keeper 的分析结果与派生图，不重复解码、不重复付费
            copy_fields(asset, keeper)
            asset.processing_status = keeper.processing_status
            share_derived_files(session, keeper, asset)
            session.flush()
            return _summary(asset, reused_from=keeper.id)

    asset.processing_status = "ingesting"
    session.flush()

    store = get_store()
    key = _original_key(session, asset)

    if not store.exists(key):
        raise IngestError(f"原文件缺失: {key}")

    # R1：原文件字节不可变，入库时重算哈希核对
    with store.open(key) as fp:
        actual = sha256_stream(fp)
    if actual != asset.file_hash:
        raise IngestError(f"原文件哈希不一致: 记录 {asset.file_hash}, 实际 {actual}")

    trip = session.get(Trip, asset.trip_id)
    local_path = _local_path(store, key)
    meta = read_capture_meta(
        path=local_path,
        file_name=asset.file_name,
        mtime_epoch=local_path.stat().st_mtime,
        trip_timezone=trip.timezone if trip else None,
    )

    asset.captured_at = meta.captured_at
    asset.captured_local = meta.captured_local
    asset.captured_tz_offset_min = meta.tz_offset_min
    asset.time_source = meta.time_source
    asset.time_confidence = meta.time_confidence
    asset.latitude = meta.latitude
    asset.longitude = meta.longitude
    asset.geo_source = meta.geo_source
    asset.geo_confidence = meta.geo_confidence
    asset.width = meta.width
    asset.height = meta.height
    asset.camera_model = meta.camera_model

    if asset.file_type == "image":
        generated = thumbnails.generate_for_asset(
            store, key, asset.file_hash, get_settings().thumb_sizes
        )
        for item in generated:
            # 先落 storage_objects（外键父表），再插 asset_files 引用
            ensure_storage_object(session, item["key"], item["bytes"], item["sha256"])
            with session.no_autoflush:
                existing = session.scalar(
                    select(AssetFile).where(
                        AssetFile.asset_id == asset.id, AssetFile.kind == item["kind"]
                    )
                )
            if existing is None:
                session.add(
                    AssetFile(
                        asset_id=asset.id,
                        kind=item["kind"],
                        storage_key=item["key"],
                        width=item["width"],
                        height=item["height"],
                        bytes=item["bytes"],
                    )
                )

        with store.open(key) as fp:
            from PIL import Image

            with Image.open(fp) as image:
                image.load()
                asset.phash = phash_mod.phash64(image)
                asset.phash_version = phash_mod.PHASH_VERSION
                breakdown = quality_mod.analyze(image)
        asset.quality_breakdown = breakdown
        asset.quality_score = breakdown["total"]
        asset.processing_status = "analyzed"
        session.flush()
        # 相似分组只重建当前这一天的范围，避免每传一张就全量 O(n²)
        if trip is not None:
            from app.analyze.similar import bucket_key, rebuild_similar_groups

            config_scope = (trip.cluster_config or {}).get("similar_scope", "day")
            rebuild_similar_groups(session, trip, bucket=bucket_key(asset, config_scope))
    else:
        # 视频：无 ffmpeg 时元数据降级，仍可入库、参与时间线（docs/03 §2）
        asset.processing_status = "ingested"

    asset.processing_error = None
    session.flush()
    return {
        "asset_id": asset.id,
        "status": asset.processing_status,
        "time_source": asset.time_source,
        "has_gps": asset.latitude is not None,
        "thumbnails": [k for k in thumbnails.THUMB_KINDS if _has_kind(session, asset.id, k)],
    }


def _has_kind(session: Session, asset_id: str, kind: str) -> bool:
    return (
        session.scalar(select(AssetFile.id).where(AssetFile.asset_id == asset_id, AssetFile.kind == kind))
        is not None
    )


def _summary(asset: Asset, **extra: object) -> dict:
    payload = {
        "asset_id": asset.id,
        "status": asset.processing_status,
        "time_source": asset.time_source,
        "has_gps": asset.latitude is not None,
    }
    payload.update(extra)
    return payload


def _local_path(store: ObjectStore, key: str):  # noqa: ANN202
    """Pillow 需要真实路径；localfs 下直接给路径，其他驱动暂不支持。"""
    from app.core.storage import LocalObjectStore

    if not isinstance(store, LocalObjectStore):
        raise NotImplementedError("当前仅支持 localfs 的对象存储驱动")
    return store._resolve(key)  # noqa: SLF001 — 同包内封装的受控访问


def mark_failed(session: Session, asset_id: str, message: str) -> None:
    asset = session.get(Asset, asset_id)
    if asset is None:
        return
    asset.processing_status = "failed"
    asset.processing_error = message[:2000]
    log.warning("素材 %s 处理失败: %s", asset_id, message)
