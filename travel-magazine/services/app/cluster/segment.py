"""旅行事件聚类（PRD §5，docs/04）。

输入：一趟旅行的素材（时间轴）
输出：Trip Day → Event → EventAsset（成员 + 代表图）

设计要点：
- 四信号（时间/距离/视觉/场景）加权，缺失的信号连权重一起剔除，不填 0；
- 距离超阈值时视觉相似度不能覆盖（不同地点的相似建筑）；
- 不确定就标 needs_review，不硬凑；
- 所有阈值来自 ClusterConfig，不写死。
"""

from __future__ import annotations

import logging
import math
from collections import defaultdict
from dataclasses import dataclass

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.cluster.config import ClusterConfig, config_from_dict
from app.db.models import Asset, Event, EventAsset, Trip, TripDay, utcnow_iso

log = logging.getLogger(__name__)
ALGORITHM_VERSION = "cluster-v1"
SPARSE_ALGORITHM_VERSION = "cluster-v1-sparse"

# (时段上限小时, 名称)：取第一个 hour < 上限的名称
PERIODS = (
    (5, "深夜"),
    (9, "清晨"),
    (11, "上午"),
    (14, "中午"),
    (17, "下午"),
    (19, "傍晚"),
    (24, "晚上"),
)


@dataclass
class Segment:
    assets: list[Asset]
    edges: list[float]  # 相邻边界的置信度


def _clamp01(value: float) -> float:
    return max(0.0, min(1.0, value))


def period_of(iso_local: str) -> str:
    try:
        hour = int(iso_local[11:13])
    except (ValueError, IndexError):
        return "时间未知"
    for limit, name in PERIODS:
        if hour < limit:
            return name
    return "深夜"


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    radius = 6371000.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = phi2 - phi1
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return 2 * radius * math.asin(math.sqrt(a))


def _hamming(a: str | None, b: str | None) -> int | None:
    if not a or not b:
        return None
    return (int(a, 16) ^ int(b, 16)).bit_count()


def _jaccard(a: list | None, b: list | None) -> float | None:
    if not a or not b:
        return None
    set_a, set_b = set(a), set(b)
    if not set_a or not set_b:
        return None
    return len(set_a & set_b) / len(set_a | set_b)


def _minutes_between(a: Asset, b: Asset) -> float:
    from datetime import datetime, timezone

    def parse(value: str) -> datetime:
        return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)

    return abs((parse(b.captured_at) - parse(a.captured_at)).total_seconds()) / 60.0


def boundary_score(prev: Asset, cur: Asset, config: ClusterConfig) -> tuple[float, float, dict]:
    """返回 (边界强度, 信号覆盖度, 明细)。强度 ≥ cut_threshold 即切分。"""
    gap = _minutes_between(prev, cur)
    parts: dict[str, float] = {"gap_min": round(gap, 1)}

    t = _clamp01(gap / config.t_gap_full)
    values: dict[str, float] = {"t": t}
    weights: dict[str, float] = {"t": config.w_t}

    if prev.latitude is not None and cur.latitude is not None:
        distance = haversine_m(prev.latitude, prev.longitude, cur.latitude, cur.longitude)
        parts["distance_m"] = round(distance, 1)
        values["g"] = min(_clamp01(distance / config.d_move_full), config.g_cap)
        weights["g"] = config.w_g
        if distance >= config.d_hard:
            parts["hard_cut"] = "distance"

    if gap >= config.t_visual_min:
        distance = _hamming(prev.phash, cur.phash)
        if distance is not None:
            values["v"] = distance / 64.0
            weights["v"] = config.w_v

    similarity = _jaccard(prev.visual_tags, cur.visual_tags)
    if similarity is not None:
        values["s"] = 1.0 - similarity
        weights["s"] = config.w_s

    total_weight = sum(weights.values())
    score = sum(weights[key] * values[key] for key in values) / total_weight
    coverage = total_weight / (config.w_t + config.w_g + config.w_v + config.w_s)

    if gap >= config.t_gap_hard:
        parts["hard_cut"] = "time"
        score = 1.0
    parts["score"] = round(score, 3)
    parts["coverage"] = round(coverage, 2)
    return score, coverage, parts


def _edge_confidence(score: float, config: ClusterConfig) -> float:
    return _clamp01(0.40 + 0.60 * abs(score - config.cut_threshold) / 0.5)


def _split_day(assets: list[Asset], config: ClusterConfig) -> list[Segment]:
    if not assets:
        return []
    segments: list[Segment] = [Segment(assets=[assets[0]], edges=[])]
    for prev, cur in zip(assets, assets[1:]):
        score, _coverage, _parts = boundary_score(prev, cur, config)
        if score >= config.cut_threshold:
            segments[-1].edges.append(_edge_confidence(score, config))
            segments.append(Segment(assets=[cur], edges=[]))
        else:
            segments[-1].assets.append(cur)

    # 段跨度太长：从最大时间间隔处二分裂
    result: list[Segment] = []
    for segment in segments:
        result.extend(_split_long(segment, config))
    return result


def _group_by_period(assets: list[Asset], config: ClusterConfig) -> list[Segment]:
    """稀疏素材的兜底成段：按「清晨/上午/中午/下午/傍晚/晚上/深夜」分桶。

    素材少的时候，细粒度切分只会切出一堆单张事件；按半天成段更接近人会怎么讲这一天。
    相邻时段若只差几十分钟（例如 18:48 与 19:02 被 19 点边界切开），合并成一件事。
    这条路径在事件上标 `cluster-v1-sparse`，算法来源不含糊。
    """
    buckets: dict[str, list[Asset]] = {}
    order: list[str] = []
    for asset in assets:
        period = period_of(asset.captured_local or "")
        if period not in buckets:
            buckets[period] = []
            order.append(period)
        buckets[period].append(asset)

    segments = [Segment(assets=buckets[period], edges=[]) for period in order]
    merged: list[Segment] = []
    for segment in segments:
        if merged and _minutes_between(merged[-1].assets[-1], segment.assets[0]) < config.sparse_merge_min:
            merged[-1].assets.extend(segment.assets)
        else:
            merged.append(segment)
    return merged


def _split_long(segment: Segment, config: ClusterConfig) -> list[Segment]:
    if len(segment.assets) < 2:
        return [segment]
    span = _minutes_between(segment.assets[0], segment.assets[-1]) / 60.0
    if span <= config.max_event_hours:
        return [segment]
    gaps = [
        _minutes_between(a, b)
        for a, b in zip(segment.assets, segment.assets[1:])
    ]
    worst = max(range(len(gaps)), key=lambda index: gaps[index])
    left = Segment(assets=segment.assets[: worst + 1], edges=[])
    right = Segment(assets=segment.assets[worst + 1 :], edges=[])
    return _split_long(left, config) + _split_long(right, config)


def _merge_tiny(segments: list[Segment], config: ClusterConfig) -> tuple[list[Segment], list[Asset]]:
    """过短的段只在「时间上贴着」时才并入邻居，否则进「其他素材」。

    真实素材踩过的坑：一天末尾那张孤零零的照片，曾被无脑并进 3.5 小时前的晚餐事件里，
    因为它只有 1 张、小于 min_event_assets。距离不该被段长规则越过。
    """
    if not segments:
        return [], []
    working = [Segment(assets=list(s.assets), edges=list(s.edges)) for s in segments]
    orphans: list[Asset] = []
    if len(working) == 1:
        return working, orphans

    changed = True
    while changed:
        changed = False
        for index, current in enumerate(working):
            if len(current.assets) >= config.min_event_assets or len(working) == 1:
                continue
            left = working[index - 1] if index > 0 else None
            right = working[index + 1] if index + 1 < len(working) else None
            options: list[tuple[float, str]] = []
            if left is not None:
                options.append((_minutes_between(left.assets[-1], current.assets[0]), "left"))
            if right is not None:
                options.append((_minutes_between(current.assets[-1], right.assets[0]), "right"))
            close = sorted(option for option in options if option[0] <= config.t_merge_min)
            if close:
                gap, side = close[0]
                if side == "left" and left is not None:
                    left.assets = left.assets + current.assets
                elif right is not None:
                    right.assets = current.assets + right.assets
                working.pop(index)
            else:
                orphans.extend(current.assets)
                working.pop(index)
            changed = True
            break
    return working, orphans


def _centrality(asset: Asset, members: list[Asset]) -> float:
    distances = [
        _hamming(asset.phash, other.phash)
        for other in members
        if other.id != asset.id and asset.phash and other.phash
    ]
    if not distances:
        return 0.5
    return 1.0 - (sum(distances) / len(distances)) / 64.0


def _normalized_quality(members: list[Asset]) -> dict[str, float]:
    """画质在事件内做 min-max 归一。

    真实素材实测：同一台手机的 quality_score 集中在 0.93~1.00，
    直接用绝对分当权重等于给噪声加权（docs/04 §6）。
    """
    scores = [asset.quality_score for asset in members if asset.quality_score is not None]
    if not scores:
        return {}
    low, high = min(scores), max(scores)
    span = high - low
    if span < 1e-6:
        return {asset.id: 1.0 for asset in members if asset.quality_score is not None}
    return {
        asset.id: (asset.quality_score - low) / span
        for asset in members
        if asset.quality_score is not None
    }


def pick_representatives(
    members: list[Asset], limit: int = 5, min_distance: int = 14
) -> list[tuple[Asset, float, dict]]:
    """同组相似图最多进 1 张；再保证已选图之间至少相距 min_distance。"""
    if not members:
        return []
    quality = _normalized_quality(members)

    # 每个相似组只留画质最高的那张做候选
    by_group: dict[str, list[Asset]] = defaultdict(list)
    for asset in members:
        by_group[asset.similarity_group_id or asset.id].append(asset)
    candidates = [
        max(group, key=lambda a: a.quality_score or 0.0) for group in by_group.values()
    ]

    ordered = sorted(members, key=lambda a: a.captured_at or "")
    first_id, last_id = ordered[0].id, ordered[-1].id

    scored: list[tuple[Asset, float, dict]] = []
    chosen: list[Asset] = []
    pool = list(candidates)
    while pool and len(chosen) < limit:
        best: tuple[Asset, float, dict] | None = None
        for asset in pool:
            narrative = 0.0
            if asset.id == first_id:
                narrative += 0.5
            if asset.id == last_id:
                narrative += 0.5
            diversity = 1.0
            if chosen:
                distances = [
                    _hamming(asset.phash, other.phash)
                    for other in chosen
                    if asset.phash and other.phash
                ]
                if distances:
                    diversity = min(1.0, (min(distances) / 32.0))
            parts = {
                "quality": round(quality.get(asset.id, 0.5), 3),
                "centrality": round(_centrality(asset, members), 3),
                "diversity": round(diversity, 3),
                "narrative": round(narrative, 3),
            }
            score = (
                0.35 * parts["quality"]
                + 0.25 * parts["centrality"]
                + 0.15 * parts["diversity"]
                + 0.15 * parts["narrative"]
                + 0.10 * 0.5  # 模板槽位适配：v1 固定中性值
            )
            if best is None or score > best[1]:
                best = (asset, score, parts)
        assert best is not None
        asset, score, parts = best
        chosen.append(asset)
        pool.remove(asset)
        scored.append((asset, round(score, 4), parts))
        # 硬性多样性下限：与已选图太像的候选直接出局，避免版面出现一排雷同画面
        pool = [
            candidate
            for candidate in pool
            if not (
                asset.phash
                and candidate.phash
                and _hamming(asset.phash, candidate.phash) < min_distance
            )
        ]
    return scored


def cluster_trip(session: Session, trip: Trip, config: ClusterConfig | None = None) -> dict:
    """重建整趟旅行的事件结构。幂等：先清空旧结果再重算。"""
    config = config or config_from_dict(trip.cluster_config)

    old_events = list(session.scalars(select(Event).where(Event.trip_id == trip.id)))
    for event in old_events:
        session.execute(delete(EventAsset).where(EventAsset.event_id == event.id))
        session.delete(event)
    for day in session.scalars(select(TripDay).where(TripDay.trip_id == trip.id)):
        session.delete(day)
    session.flush()

    assets = [
        asset
        for asset in session.scalars(
            select(Asset).where(Asset.trip_id == trip.id, Asset.deleted_at.is_(None))
        )
        if asset.captured_at and asset.time_source in ("exif", "video_meta", "filename")
    ]
    assets.sort(key=lambda a: (a.captured_at or "", a.id))

    by_date: dict[str, list[Asset]] = defaultdict(list)
    for asset in assets:
        by_date[(asset.captured_local or "")[:10]].append(asset)

    stats = {"days": 0, "events": 0, "unplaced": 0, "representatives": 0, "sparse_days": 0}
    day_rows: dict[str, TripDay] = {}
    for index, date in enumerate(sorted(by_date), start=1):
        day = TripDay(
            trip_id=trip.id,
            date=date or None,
            day_index=index,
            timezone=trip.timezone,
        )
        session.add(day)
        session.flush()
        day_rows[date] = day
        stats["days"] += 1

    sort_key = 0
    for date in sorted(by_date):
        day_assets = by_date[date]
        sparse = len(day_assets) < config.sparse_day_max_assets
        if sparse:
            segments, orphans = _group_by_period(day_assets, config), []
            stats["sparse_days"] = stats.get("sparse_days", 0) + 1
        else:
            segments, orphans = _merge_tiny(_split_day(day_assets, config), config)
        stats["unplaced"] += len(orphans)

        for segment in segments:
            members = segment.assets
            first, last = members[0], members[-1]
            if sparse:
                # 粗分组是刻意选择的粒度，不是「边界不确定」，所以不按边界置信度打折
                confidence = 0.65
            else:
                coverage = _coverage_of(members, config)
                edge_conf_mean = (
                    sum(segment.edges) / len(segment.edges) if segment.edges else 0.5
                )
                confidence = edge_conf_mean * (0.6 + 0.4 * coverage)
            period = period_of(first.captured_local or "")
            event = Event(
                trip_id=trip.id,
                day_id=day_rows[date].id,
                title=f"{period} · {len(members)} 张",
                title_source="auto",
                start_time=first.captured_at,
                end_time=last.captured_at,
                location_name=None,
                location_source="unknown",
                location_confidence=0.0,
                classification_confidence=round(_clamp01(confidence), 3),
                needs_review=1 if confidence < config.conf_review_threshold else 0,
                sort_key=sort_key,
                algorithm_version=SPARSE_ALGORITHM_VERSION if sparse else ALGORITHM_VERSION,
            )
            session.add(event)
            session.flush()
            sort_key += 1

            for asset in members:
                session.add(
                    EventAsset(event_id=event.id, asset_id=asset.id, role="member")
                )
            representatives = pick_representatives(
                members, limit=5, min_distance=config.rep_min_distance
            )
            for rank, (asset, score, parts) in enumerate(representatives):
                session.add(
                    EventAsset(
                        event_id=event.id,
                        asset_id=asset.id,
                        role="representative",
                        rank=rank,
                        score=score,
                        reason=parts,
                    )
                )
                stats["representatives"] += 1
            stats["events"] += 1

    trip.start_date = min(by_date) if by_date else None
    trip.end_date = max(by_date) if by_date else None
    trip.status = "ready"
    trip.updated_at = utcnow_iso()
    session.flush()
    log.info("聚类完成 trip=%s %s", trip.id, stats)
    return stats


def _coverage_of(members: list[Asset], config: ClusterConfig) -> float:
    """该事件内可用信号的平均覆盖度（无 GPS 时明显偏低，用于打折置信度）。"""
    if len(members) < 2:
        return 0.5
    total = 0.0
    for prev, cur in zip(members, members[1:]):
        _score, coverage, _parts = boundary_score(prev, cur, config)
        total += coverage
    return total / (len(members) - 1)
