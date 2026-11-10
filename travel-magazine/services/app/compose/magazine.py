"""把聚类结果编排成杂志页面（docs/06 的 Block 结构）。

AI 只提供文字（outline/chapter），排版完全由这里决定 —— AI 不写 HTML。
没有 AI 文案时用确定性兜底文案（fact 级、只描述事实与画面），保证链路永远能出结果。
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.cluster.segment import period_of
from app.db.models import (
    Asset,
    Event,
    EventAsset,
    MagazineDocument,
    MagazinePage,
    Trip,
    TripDay,
    utcnow_iso,
)

TEMPLATE_ID = "editorial-serif"
TEMPLATE_VERSION = 1


def _demo_copy(trip: Trip) -> dict:
    return {
        "subtitle": f"{trip.start_date or ''} — {trip.end_date or ''}".strip(" —"),
    }


def _assets_by_role(session: Session, event_id: str) -> list[Asset]:
    rows = list(
        session.scalars(
            select(Asset)
            .join(EventAsset, EventAsset.asset_id == Asset.id)
            .where(EventAsset.event_id == event_id, EventAsset.role == "representative")
            .order_by(EventAsset.rank)
        )
    )
    return rows


def _members(session: Session, event_id: str) -> list[Asset]:
    return list(
        session.scalars(
            select(Asset)
            .join(EventAsset, EventAsset.asset_id == Asset.id)
            .where(EventAsset.event_id == event_id, EventAsset.role == "member")
            .order_by(Asset.captured_at)
        )
    )


def _orphans_of_day(session: Session, trip: Trip, date: str | None) -> list[Asset]:
    """没有进入任何事件的素材（按天）。它们会单独成页，不会消失。"""
    used = set(session.scalars(select(EventAsset.asset_id).join(Event, Event.id == EventAsset.event_id).where(Event.trip_id == trip.id)))
    assets = [
        asset
        for asset in session.scalars(
            select(Asset).where(Asset.trip_id == trip.id, Asset.deleted_at.is_(None))
        )
        if asset.id not in used and (asset.captured_local or "")[:10] == (date or "")
    ]
    assets.sort(key=lambda a: a.captured_at or "")
    return assets


def _page_photos(session: Session, event_id: str, limit: int = 3, min_gap_s: int = 120) -> list[Asset]:
    """挑这一页要用的照片。

    pHash 只能判断「整体画面像不像」，判断不了「同一锅换个角度拍的三张」——
    实测那三张两两距离 28~30，算法认为不同，读者只觉得重复。
    所以版面层再加一条规则：同一事件内，相隔不足 2 分钟的画面最多出一张。
    """
    from datetime import datetime

    reps = _assets_by_role(session, event_id)

    def stamp(asset: Asset) -> datetime | None:
        if not asset.captured_at:
            return None
        try:
            return datetime.strptime(asset.captured_at, "%Y-%m-%dT%H:%M:%SZ")
        except ValueError:
            return None

    picked: list[Asset] = []
    for asset in reps:
        if len(picked) >= limit:
            break
        moment = stamp(asset)
        if moment is None or all(
            stamp(other) is not None and abs((moment - stamp(other)).total_seconds()) >= min_gap_s
            for other in picked
        ):
            picked.append(asset)

    # 只凑出 1 张时，放宽规则补第 2 张，避免整页只有一张图
    if len(picked) < 2:
        for asset in reps:
            if asset not in picked:
                picked.append(asset)
                break
    return picked[:limit]


def _day_line(session: Session, event: Event) -> str:
    """目录里的一行：用成员素材的本地时间判断「上午/下午」，不能用 event.start_time（那是 UTC）。"""
    members = _members(session, event.id)
    if not members:
        return ""
    period = period_of(members[0].captured_local or "")
    return f"{period} {len(members)} 张"


def _caption_for(asset: Asset) -> dict:
    when = (asset.captured_local or "")[11:16]
    return {"text": when, "fact_level": "fact"}


def compose_magazine(
    session: Session,
    trip: Trip,
    copy: dict | None = None,
    template_id: str = TEMPLATE_ID,
) -> MagazineDocument:
    """从事件结构生成页面。copy 可选：AI 写好的标题/导语/描述。"""
    copy = copy or {}
    events = list(
        session.scalars(select(Event).where(Event.trip_id == trip.id).order_by(Event.sort_key))
    )
    days = list(
        session.scalars(select(TripDay).where(TripDay.trip_id == trip.id).order_by(TripDay.day_index))
    )
    if not events:
        raise ValueError("没有事件可以排版，请先运行聚类")

    # 事件的稳定引用：d{天序号}e{当天顺序}。事件 id 每次重建都会变，
    # 文案不能依赖它，否则重跑一次聚类文案就全部失配。
    day_index = {day.id: day.day_index for day in days}
    counters: dict[int, int] = {}
    refs: dict[str, str] = {}
    for event in events:
        index = day_index.get(event.day_id or "", 0)
        counters[index] = counters.get(index, 0) + 1
        refs[event.id] = f"d{index}e{counters[index]}"

    def chapter_for(event_id: str) -> dict:
        table = copy.get("events") or {}
        return table.get(refs.get(event_id, ""), {}) or table.get(event_id, {})

    document = MagazineDocument(
        trip_id=trip.id,
        template_id=template_id,
        template_version=TEMPLATE_VERSION,
        status="composed",
        outline=copy or None,
        theme={"name": "editorial-serif", "accent": "#b4552d"},
        validation={"violations": []},
    )
    session.add(document)
    session.flush()

    pages: list[dict] = []

    # 1. 封面：文案可以指定用哪一段的代表图（cover_ref），否则取第一个事件的代表图
    cover_event = next(
        (event for event in events if refs[event.id] == copy.get("cover_ref")), events[0]
    )
    cover_asset = _assets_by_role(session, cover_event.id)[:1] or _members(session, cover_event.id)[:1]
    pages.append(
        {
            "page_type": "cover",
            "blocks": [
                {"type": "kicker", "text": {"text": "TRAVEL STORY", "fact_level": "fact"}},
                {
                    "type": "heading",
                    "level": 1,
                    "text": {
                        "text": copy.get("trip_title") or trip.title,
                        "fact_level": "user" if not copy.get("trip_title") else "inference",
                    },
                },
                {"type": "paragraph", "text": {"text": _demo_copy(trip)["subtitle"], "fact_level": "fact"}},
                {
                    "type": "photo",
                    "assetId": cover_asset[0].id if cover_asset else None,
                    "slot": "hero",
                },
            ],
        }
    )

    # 2. 概览：数字 + 目录 + 一张横跨几天的照片条
    photo_total = sum(len(_members(session, event.id)) for event in events)
    overview_photos: list[str] = []
    for day in days:
        day_events = [event for event in events if event.day_id == day.id]
        for event in day_events:
            photos = _assets_by_role(session, event.id)
            if photos and len(overview_photos) < 3:
                overview_photos.append(photos[0].id)
                break

    overview_blocks: list[dict] = [
        {"type": "kicker", "text": {"text": "OVERVIEW", "fact_level": "fact"}},
        {"type": "heading", "level": 2, "text": {"text": "这趟旅行", "fact_level": "fact"}},
        {
            "type": "lede",
            "text": {
                "text": copy.get("overview")
                or f"{len(events)} 段记录，{photo_total} 张照片，分布在 {len(days)} 天里。",
                "fact_level": "inference" if copy.get("overview") else "fact",
            },
        },
        {
            "type": "facts",
            "items": [
                {"label": "天数", "value": str(len(days))},
                {"label": "照片", "value": str(photo_total)},
                {"label": "记录", "value": str(len(events))},
            ],
        },
        {
            "type": "list",
            "items": [
                {
                    "label": copy.get("days", {}).get(str(day.day_index), day.date or ""),
                    "text": " · ".join(
                        _day_line(session, event) for event in events if event.day_id == day.id
                    ),
                }
                for day in days
            ],
        },
    ]
    if overview_photos:
        overview_blocks.append({"type": "photoGrid", "assetIds": overview_photos, "layout": "3"})
    pages.append({"page_type": "overview", "blocks": overview_blocks})

    # 2.5 行程页：没有坐标也能看的一条线（不画假地图，只排时间和地名）
    places = copy.get("places") or {}
    stops: list[dict] = []
    for day in days:
        for event in events:
            if event.day_id != day.id:
                continue
            members = _members(session, event.id)
            if not members:
                continue
            local = members[0].captured_local or ""
            ref = refs[event.id]
            # 没有可靠地名时用事件标题兜底：那是标题，不是编造的地点
            label = places.get(ref) or (copy.get("events", {}).get(ref, {}) or {}).get("heading")
            stops.append(
                {
                    "day": f"{day.day_index}日",
                    "time": local[11:16],
                    "label": label or period_of(local),
                    "detail": f"{period_of(local)} · {len(members)} 张"
                    + ("（推断）" if ref in (copy.get("inferred_places") or []) else ""),
                }
            )
    if len(stops) >= 3:
        pages.append(
            {
                "page_type": "route",
                "blocks": [
                    {"type": "kicker", "text": {"text": "ROUTE", "fact_level": "fact"}},
                    {
                        "type": "heading",
                        "level": 2,
                        "text": {"text": "行程", "fact_level": "fact"},
                    },
                    {
                        "type": "paragraph",
                        "text": {
                            "text": copy.get("route_note")
                            or "按拍摄时间排列。照片没有坐标，这里只排先后与停留，不画地理位置。",
                            "fact_level": "fact",
                        },
                    },
                    {"type": "route", "items": stops},
                ],
            }
        )

    # 3. 每天 + 每个事件
    for day in days:
        day_events = [event for event in events if event.day_id == day.id]
        if not day_events:
            continue
        opening = _assets_by_role(session, day_events[0].id)[:1]
        pages.append(
            {
                "page_type": "day_opening",
                "blocks": [
                    {
                        "type": "kicker",
                        "text": {"text": f"DAY {day.day_index:02d}", "fact_level": "fact"},
                    },
                    {
                        "type": "heading",
                        "level": 2,
                        "text": {
                            "text": copy.get("days", {}).get(str(day.day_index), day.date or ""),
                            "fact_level": "inference" if copy.get("days") else "fact",
                        },
                    },
                    {"type": "photo", "assetId": opening[0].id if opening else None, "slot": "full"},
                ],
            }
        )

        extras = _orphans_of_day(session, trip, day.date)
        if extras:
            # 没成事件的零散照片也是记忆，单独一页放着，不硬塞进别的事件
            pages.append(
                {
                    "page_type": "event_spread",
                    "blocks": [
                        {"type": "kicker", "text": {"text": "当天的其他画面", "fact_level": "fact"}},
                        {
                            "type": "photoGrid",
                            "assetIds": [asset.id for asset in extras[:6]],
                            "layout": "3",
                        },
                    ],
                }
            )

        for event in day_events:
            chapter = chapter_for(event.id)
            photos = _page_photos(session, event.id)
            blocks: list[dict] = [
                {
                    "type": "heading",
                    "level": 3,
                    "text": {
                        "text": chapter.get("heading") or event.title,
                        "fact_level": "inference" if chapter.get("heading") else "fact",
                    },
                }
            ]
            if chapter.get("body"):
                blocks.append(
                    {"type": "paragraph", "text": {"text": chapter["body"], "fact_level": "inference"}}
                )
            if photos:
                blocks.append(
                    {
                        "type": "photo",
                        "assetId": photos[0].id,
                        "slot": "half" if len(photos) > 1 else "full",
                        "caption": chapter.get("caption") and {
                            "text": chapter["caption"],
                            "fact_level": "inference",
                        }
                        or _caption_for(photos[0]),
                    }
                )
            if len(photos) > 1:
                extra = [asset.id for asset in photos[1:3]]
                # 一页最多 1 张大图 + 2 张小图：更多就变成相册，不是杂志
                blocks.append(
                    {
                        "type": "photoGrid",
                        "assetIds": extra,
                        "layout": "3" if len(extra) >= 3 else "2",
                    }
                )
            pages.append({"page_type": "event_spread", "blocks": blocks, "event_ids": [event.id]})

    # 4. 结束页
    pages.append(
        {
            "page_type": "closing",
            "blocks": [
                {"type": "divider"},
                {
                    "type": "paragraph",
                    "text": {
                        "text": copy.get("closing")
                        or f"以上 {photo_total} 张照片，按拍摄时间与画面整理成 {len(events)} 段记录。",
                        "fact_level": "inference" if copy.get("closing") else "fact",
                    },
                },
            ],
        }
    )

    for index, page in enumerate(pages):
        session.add(
            MagazinePage(
                document_id=document.id,
                page_index=index,
                page_type=page["page_type"],
                blocks=page["blocks"],
                event_ids=page.get("event_ids"),
            )
        )

    document.page_count = len(pages)
    document.updated_at = utcnow_iso()
    trip.status = "completed"
    session.flush()
    return document
