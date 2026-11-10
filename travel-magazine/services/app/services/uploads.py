"""上传落库：临时文件 → 魔数校验 → 内容哈希 → 内容寻址存储 → 素材行 + ingest 任务。"""

from __future__ import annotations

import shutil
import tempfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.storage import get_store, orig_key
from app.db.models import (
    Asset,
    AssetFile,
    AssetGroup,
    AssetGroupMember,
    Trip,
)
from app.ingest.hashing import sha256_file
from app.ingest.mime import UnsupportedFileType, sniff
from app.services.ingest import ensure_storage_object
from app.services.shared import copy_fields, share_derived_files
from app.services.trips import enqueue_job


class UploadTooLarge(ValueError):
    pass


def store_upload(session: Session, trip: Trip, source: Path, file_name: str, max_bytes: int) -> Asset:
    size = source.stat().st_size
    if size == 0:
        raise ValueError("空文件")
    if size > max_bytes:
        raise UploadTooLarge(f"文件超过上限 {max_bytes} 字节")

    file_type, mime = sniff(source)
    sha = sha256_file(source)

    store = get_store()
    key = orig_key(trip.id, sha, file_name)
    if not store.exists(key):
        store.put_file(source, key)
    ensure_storage_object(session, key, size, sha)

    # 重复判定只看内容哈希，与「keeper 是否已分析完」解耦：
    # 上传很快、worker 有延迟，若依赖分析状态就会漏判（首版踩过这个坑）。
    keeper = session.scalar(
        select(Asset)
        .where(Asset.trip_id == trip.id, Asset.file_hash == sha)
        .order_by(Asset.is_primary.desc(), Asset.created_at)
        .limit(1)
    )
    keeper_ready = keeper is not None and keeper.processing_status in ("analyzed", "ingested")

    asset = Asset(
        trip_id=trip.id,
        file_name=file_name[:400],
        file_type=file_type,
        file_size=size,
        mime_type=mime,
        file_hash=sha,
        is_primary=0 if keeper is not None else 1,
        processing_status="uploaded",
    )
    if keeper_ready:
        copy_fields(asset, keeper)
        asset.processing_status = keeper.processing_status

    session.add(asset)
    session.flush()

    session.add(
        AssetFile(
            asset_id=asset.id,
            kind="original",
            storage_key=key,
            width=asset.width,
            height=asset.height,
            bytes=size,
        )
    )

    if keeper is not None:
        _record_exact_duplicate(session, trip.id, sha, keeper, asset)
        if keeper_ready:
            share_derived_files(session, keeper, asset)

    # keeper 还没分析完时，重复素材同样入队：worker 处理时若 keeper 已好就复用，否则自行分析。
    if not keeper_ready:
        enqueue_job(session, trip.id, "asset.ingest", {"asset_id": asset.id}, priority=10)

    session.flush()
    return asset


def _record_exact_duplicate(
    session: Session, trip_id: str, sha: str, keeper: Asset, asset: Asset
) -> None:
    """完全重复组 = 同一 SHA-256 的素材集合。只记录关系，不删除任何文件。"""
    group = session.scalar(
        select(AssetGroup).where(
            AssetGroup.trip_id == trip_id,
            AssetGroup.kind == "exact",
            AssetGroup.signature == sha,
        )
    )
    if group is None:
        group = AssetGroup(
            trip_id=trip_id,
            kind="exact",
            signature=sha,
            keeper_asset_id=keeper.id,
            member_count=1,
            algorithm_version="sha256",
        )
        session.add(group)
        session.flush()
        session.add(AssetGroupMember(group_id=group.id, asset_id=keeper.id, distance=0, is_keeper=1))
    session.add(AssetGroupMember(group_id=group.id, asset_id=asset.id, distance=0, is_keeper=0))
    group.member_count += 1
    asset.duplicate_group_id = group.id
    keeper.duplicate_group_id = group.id
    session.flush()


def save_temp_upload(chunks) -> Path:  # noqa: ANN001
    """把上传流落到临时文件，全程不整文件进内存。"""
    handle, path_text = tempfile.mkstemp(prefix="tm-upload-", suffix=".bin")
    path = Path(path_text)
    try:
        with open(handle, "wb") as out:
            shutil.copyfileobj(chunks, out, length=1024 * 1024)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return path


@contextmanager
def temp_upload(chunks) -> Iterator[Path]:  # noqa: ANN001
    """上传临时文件的唯一生命周期管理点（含清理），调用方不碰文件系统。"""
    path = save_temp_upload(chunks)
    try:
        yield path
    finally:
        path.unlink(missing_ok=True)


__all__ = ["store_upload", "save_temp_upload", "temp_upload", "UploadTooLarge", "UnsupportedFileType"]
