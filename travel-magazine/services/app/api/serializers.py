"""对外 DTO 构造。所有字段限制在此，避免把 latitude/longitude 之类的内部字段顺手漏出去。"""

from __future__ import annotations

from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import signed_asset_path
from app.db.models import Asset, AssetFile, AssetGroup

THUMB_PREFERENCE = ("thumb_1024", "thumb_320", "thumb_2048", "poster")


def asset_dtos(session: Session, assets: list[Asset]) -> list[dict]:
    if not assets:
        return []
    kinds_by_asset: dict[str, dict[str, AssetFile]] = defaultdict(dict)
    rows = session.scalars(
        select(AssetFile).where(AssetFile.asset_id.in_([asset.id for asset in assets]))
    )
    for row in rows:
        kinds_by_asset[row.asset_id][row.kind] = row

    group_ids = {asset.similarity_group_id for asset in assets if asset.similarity_group_id}
    group_sizes: dict[str, int] = {}
    keepers: set[str] = set()
    if group_ids:
        for group in session.scalars(select(AssetGroup).where(AssetGroup.id.in_(group_ids))):
            group_sizes[group.id] = group.member_count
            if group.keeper_asset_id:
                keepers.add(group.keeper_asset_id)

    result: list[dict] = []
    for asset in assets:
        files = kinds_by_asset.get(asset.id, {})
        thumb_kind = next((kind for kind in THUMB_PREFERENCE if kind in files), None)
        result.append(
            {
                "id": asset.id,
                "file_name": asset.file_name,
                "file_type": asset.file_type,
                "file_size": asset.file_size,
                "status": asset.processing_status,
                "captured_at": asset.captured_at,
                "captured_local": asset.captured_local,
                "time_source": asset.time_source,
                "time_confidence": asset.time_confidence,
                "has_gps": asset.latitude is not None,
                "width": asset.width,
                "height": asset.height,
                "quality_score": asset.quality_score,
                "is_primary": bool(asset.is_primary),
                "similar_group_size": group_sizes.get(asset.similarity_group_id or "", 0),
                # 相似组内只展示 keeper（画质最高那张），其余折叠
                "is_similar_keeper": asset.id in keepers,
                "thumb_url": signed_asset_path(asset.id, thumb_kind) if thumb_kind else None,
                "original_available": "original" in files,
                "error": asset.processing_error,
            }
        )
    return result


def time_label(asset: Asset) -> str:
    if asset.captured_local:
        return asset.captured_local.replace("T", " ")
    return "时间未知"
