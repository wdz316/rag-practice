"""素材文件分发：只按能力签名访问派生图，原始文件默认不对外。

签名 URL 中 kind 必须是派生规格之一；请求 original 直接拒绝，避免「原图直链」习惯性外泄。
"""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from fastapi import Depends

from app.api.deps import get_db, verify_asset_capability
from app.core.storage import get_store
from app.db.models import AssetFile

router = APIRouter(prefix="/api/assets", tags=["assets"])

SERVEABLE_KINDS = {"thumb_320", "thumb_1024", "thumb_2048", "poster"}
_MEDIA_TYPES = {"webp": "image/webp", "jpg": "image/jpeg", "png": "image/png"}


@router.get("/{asset_id}/file")
def get_asset_file(
    asset_id: str,
    kind: str = Query(...),
    exp: int = Query(...),
    sig: str = Query(...),
    db: Session = Depends(get_db),
) -> Response:
    if kind not in SERVEABLE_KINDS:
        raise HTTPException(status_code=403, detail="该规格不对外提供")
    if not verify_asset_capability(asset_id, kind, exp, sig):
        raise HTTPException(status_code=403, detail="链接无效或已过期")

    row = db.scalar(
        select(AssetFile).where(AssetFile.asset_id == asset_id, AssetFile.kind == kind)
    )
    if row is None:
        raise HTTPException(status_code=404, detail="文件不存在")

    store = get_store()
    if not store.exists(row.storage_key):
        raise HTTPException(status_code=404, detail="文件不存在")

    suffix = row.storage_key.rsplit(".", 1)[-1].lower()
    with store.open(row.storage_key) as fp:
        payload = fp.read()
    return Response(
        content=payload,
        media_type=_MEDIA_TYPES.get(suffix, "application/octet-stream"),
        headers={"Cache-Control": "private, max-age=300"},
    )
