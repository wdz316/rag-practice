"""相似照片分组（pHash + Union-Find）。

与「完全重复」的区别：
- 完全重复 = 字节相同（SHA-256），已在上传阶段处理，共用一份存储对象；
- 相似 = 画面几乎一样但字节不同（连拍、轻微位移、曝光差异），本模块负责。

只建立分组关系，**永不删除任何素材**（PRD §4.4）。分组的作用是：
1. 选代表图时同一组最多进 1 张；
2. 杂志里不出现一排雷同画面；
3. 让用户看得见「系统知道这几张是一回事」。
"""

from __future__ import annotations

import logging
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.cluster.config import config_from_dict
from app.db.models import Asset, AssetGroup, AssetGroupMember, Trip

log = logging.getLogger(__name__)

ALGORITHM_VERSION = "phash64-v1"
NO_TIME_BUCKET = "__no_time__"


def bucket_key(asset: Asset, scope: str) -> str:
    """分组范围。day 避免把不同日子的相似建筑并成一组（PRD §5.4）。"""
    if scope == "trip":
        return "trip"
    return asset.captured_local[:10] if asset.captured_local else NO_TIME_BUCKET


def hamming(a: str, b: str) -> int:
    return (int(a, 16) ^ int(b, 16)).bit_count()


def rebuild_similar_groups(session: Session, trip: Trip, bucket: str | None = None) -> dict:
    """重建相似组。bucket=None 重建整趟；给定 bucket 只重建那一个分组范围。

    幂等：可以重复调用。每次都会先删掉该范围内旧的相似组（不是删素材）。
    """
    config = config_from_dict(trip.cluster_config)
    scope = config.similar_scope

    # 1. 清掉范围内旧分组（成员先删，避免依赖数据库级联行为）
    stale = [
        group
        for group in session.scalars(
            select(AssetGroup).where(AssetGroup.trip_id == trip.id, AssetGroup.kind == "similar")
        )
        if bucket is None or group.signature == bucket
    ]
    touched_asset_ids: set[str] = set()
    for group in stale:
        for member in session.scalars(
            select(AssetGroupMember).where(AssetGroupMember.group_id == group.id)
        ):
            touched_asset_ids.add(member.asset_id)
            session.delete(member)
        session.flush()
        session.delete(group)
    if touched_asset_ids:
        for asset in session.scalars(select(Asset).where(Asset.id.in_(touched_asset_ids))):
            asset.similarity_group_id = None
    session.flush()

    # 2. 取候选：只有 primary（完全重复的副本不参与），必须有 phash
    candidates = [
        asset
        for asset in session.scalars(
            select(Asset).where(
                Asset.trip_id == trip.id,
                Asset.is_primary == 1,
                Asset.phash.is_not(None),
                Asset.deleted_at.is_(None),
            )
        )
        if bucket is None or bucket_key(asset, scope) == bucket
    ]

    buckets: dict[str, list[Asset]] = defaultdict(list)
    for asset in candidates:
        buckets[bucket_key(asset, scope)].append(asset)

    threshold = config.phash_threshold
    stats = {"buckets": len(buckets), "groups": 0, "grouped_assets": 0, "pairs": 0}

    for key, members in buckets.items():
        if len(members) < 2:
            continue
        # 3. Union-Find 求连通分量（允许 A~B、B~C 的链式合并）
        parent = list(range(len(members)))

        def find(index: int) -> int:
            while parent[index] != index:
                parent[index] = parent[parent[index]]
                index = parent[index]
            return index

        for i in range(len(members)):
            for j in range(i + 1, len(members)):
                stats["pairs"] += 1
                if hamming(members[i].phash, members[j].phash) <= threshold:
                    root_i, root_j = find(i), find(j)
                    if root_i != root_j:
                        parent[root_j] = root_i

        components: dict[int, list[Asset]] = defaultdict(list)
        for index, asset in enumerate(members):
            components[find(index)].append(asset)

        for component in components.values():
            if len(component) < 2:
                continue
            keeper = max(component, key=lambda a: (a.quality_score or 0.0, a.created_at))
            group = AssetGroup(
                trip_id=trip.id,
                kind="similar",
                signature=key,
                keeper_asset_id=keeper.id,
                member_count=len(component),
                algorithm_version=ALGORITHM_VERSION,
            )
            session.add(group)
            session.flush()
            for asset in component:
                session.add(
                    AssetGroupMember(
                        group_id=group.id,
                        asset_id=asset.id,
                        distance=0 if asset.id == keeper.id else float(hamming(asset.phash, keeper.phash)),
                        is_keeper=1 if asset.id == keeper.id else 0,
                    )
                )
                asset.similarity_group_id = group.id
            stats["groups"] += 1
            stats["grouped_assets"] += len(component)

    session.flush()
    log.info("相似分组重建 trip=%s bucket=%s %s", trip.id, bucket, stats)
    return stats
