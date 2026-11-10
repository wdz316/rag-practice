"""素材文件分发：只按能力签名访问派生图，原始文件默认不对外。

签名 URL 中 kind 必须是派生规格之一；请求 original 直接拒绝，避免「原图直链」习惯性外泄。
fmt=jpg 时会按需转码并缓存：PDF 里嵌 WebP 会被浏览器无损重编码，一本 23 页的杂志能涨到 170MB。
"""

from __future__ import annotations

import hashlib
import io

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_db, verify_asset_capability
from app.core.storage import get_store
from app.db.models import AssetFile
from app.services.ingest import ensure_storage_object

router = APIRouter(prefix="/api/assets", tags=["assets"])

SERVEABLE_KINDS = {"thumb_320", "thumb_1024", "thumb_2048", "poster"}
_MEDIA_TYPES = {"webp": "image/webp", "jpg": "image/jpeg", "png": "image/png"}
_JPEG_QUALITY = 88


def _transcode_to_jpeg(session: Session, store, row: AssetFile) -> tuple[bytes, str]:
    """把派生 WebP 转成 JPEG 并缓存（内容寻址，key 以 .jpg 结尾）。"""
    cached_key = row.storage_key.rsplit(".", 1)[0] + ".jpg"
    if store.exists(cached_key):
        with store.open(cached_key) as fp:
            return fp.read(), cached_key

    with store.open(row.storage_key) as fp:
        with Image.open(fp) as image:
            image.load()
            rgb = image.convert("RGB")
            buffer = io.BytesIO()
            rgb.save(buffer, format="JPEG", quality=_JPEG_QUALITY, optimize=True)
    payload = buffer.getvalue()
    store.put_bytes(cached_key, payload)
    ensure_storage_object(session, cached_key, len(payload), hashlib.sha256(payload).hexdigest())
    session.commit()
    return payload, cached_key


@router.get("/{asset_id}/file")
def get_asset_file(
    asset_id: str,
    kind: str = Query(...),
    exp: int = Query(...),
    sig: str = Query(...),
    fmt: str = Query(default="webp"),
    db: Session = Depends(get_db),
) -> Response:
    if kind not in SERVEABLE_KINDS:
        raise HTTPException(status_code=403, detail="该规格不对外提供")
    if fmt not in ("webp", "jpg"):
        raise HTTPException(status_code=400, detail="不支持的格式")
    if not verify_asset_capability(asset_id, kind, fmt, exp, sig):
        raise HTTPException(status_code=403, detail="链接无效或已过期")

    row = db.scalar(select(AssetFile).where(AssetFile.asset_id == asset_id, AssetFile.kind == kind))
    if row is None:
        raise HTTPException(status_code=404, detail="文件不存在")

    store = get_store()
    if not store.exists(row.storage_key):
        raise HTTPException(status_code=404, detail="文件不存在")

    if fmt == "jpg" and row.storage_key.lower().endswith(".webp"):
        payload, _key = _transcode_to_jpeg(db, store, row)
        media_type = "image/jpeg"
    else:
        with store.open(row.storage_key) as fp:
            payload = fp.read()
        suffix = row.storage_key.rsplit(".", 1)[-1].lower()
        media_type = _MEDIA_TYPES.get(suffix, "application/octet-stream")

    return Response(
        content=payload,
        media_type=media_type,
        headers={"Cache-Control": "private, max-age=300"},
    )
