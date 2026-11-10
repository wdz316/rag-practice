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


def _page_photos(
    session: Session,
    event_id: str,
    used: set[str] | None = None,
    limit: int = 3,
    min_gap_s: int = 120,
) -> list[Asset]:
    """挑这一页要用的照片。

    pHash 只能判断「整体画面像不像」，判断不了「同一锅换个角度拍的三张」——
    实测那三张两两距离 28~30，算法认为不同，读者只觉得重复。
    所以版面层再加一条规则：同一事件内，相隔不足 2 分钟的画面最多出一张。
    """
    from datetime import datetime

    used = used if used is not None else set()
    reps = [asset for asset in _assets_by_role(session, event_id) if asset.id not in used]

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
    for asset in picked:
        used.add(asset.id)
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

    # ---------------------------------------------------------------- 选图预算
    # 全篇共用一份「已用照片」清单：默认一张照片只出现一次。
    # 封面夜景在正文里再出现一次，是这次被用户抓到的真实问题；
    # 有意复用（封面 ↔ 结束页呼应）必须由文案显式声明 closing_echo，不算算法重复。
    used: set[str] = set()

    def take(candidates: list[Asset], count: int = 1) -> list[Asset]:
        picked: list[Asset] = []
        for asset in candidates:
            if asset.id in used:
                continue
            picked.append(asset)
            used.add(asset.id)
            if len(picked) >= count:
                break
        return picked

    def reps_of(event_id: str) -> list[Asset]:
        return _assets_by_role(session, event_id)

    # 分配顺序就是优先级：有文字的页面先拿图，装饰性位置只捡剩下的。
    # 之前是「封面/日开篇先拿」，结果把事件页最好的那张拿走，正文配上了一只猫，
    # 而正文写的是竹林 —— 去重不能以配错图为代价。

    # A. 结束页：从「有富余」的事件里预留一张（取最末位那张，不抢正文的头图）
    closing_asset: Asset | None = None
    if not copy.get("closing_echo"):
        for event in reversed(events):
            reps = reps_of(event.id)
            if len(reps) < 3:
                continue
            closing_asset = reps[-1]
            used.add(closing_asset.id)
            break

    # B. 封面。算法挑封面不可靠（实测挑出过「熊猫」「采耳价目表」），
    #    所以由文案显式指定「哪一段的第几张」；没指定时才回退到算法。
    cover_asset: list[Asset] = []
    preferred_ref = copy.get("cover_ref")
    preferred_event = next((e for e in events if refs[e.id] == preferred_ref), None)
    if preferred_event is not None:
        reps = reps_of(preferred_event.id)
        rank = int(copy.get("cover_rank") or 0)
        if reps:
            chosen = reps[min(max(rank, 0), len(reps) - 1)]
            used.add(chosen.id)
            cover_asset = [chosen]
    if not cover_asset:
        rich = [event for event in events if len(reps_of(event.id)) >= 4]
        for event in sorted(rich, key=lambda e: -(reps_of(e.id)[1].quality_score or 0)):
            second = reps_of(event.id)[1]
            if second.id in used:
                continue
            used.add(second.id)
            cover_asset = [second]
            break
    if not cover_asset:
        spare = [a for e in events for a in reps_of(e.id) if a.id not in used]
        cover_asset = take(sorted(spare, key=lambda a: -(a.quality_score or 0)))

    # C. 事件页（有正文，图必须对得上）
    event_photos: dict[str, list[Asset]] = {
        event.id: _page_photos(session, event.id, used) for event in events
    }

    # D. 日开篇：只捡当天剩下的；同一天里优先捡「不是紧跟的那个事件」的照片
    day_opening: dict[str, Asset | None] = {}
    for day in days:
        day_events = [event for event in events if event.day_id == day.id]
        same_day = [
            asset
            for event in day_events
            for asset in reps_of(event.id)
            if asset.id not in used
        ]
        other_events = [
            asset
            for event in day_events[1:]
            for asset in reps_of(event.id)
            if asset.id not in used
        ]
        picked = take(other_events or same_day)
        day_opening[day.id] = picked[0] if picked else None

    # E. 概览照片条：继续捡剩下的
    overview_ids: list[str] = []
    for day in days:
        day_events = [event for event in events if event.day_id == day.id]
        picked = take([a for event in day_events for a in reps_of(event.id) if a.id not in used])
        if picked:
            overview_ids.append(picked[0].id)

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

    # 1. 封面（没有可用照片时做纯文字封面，而不是留一个空图位）
    cover_blocks: list[dict] = [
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
    ]
    if cover_asset:
        cover_blocks.append({"type": "photo", "assetId": cover_asset[0].id, "slot": "hero"})
    pages.append({"page_type": "cover", "blocks": cover_blocks})

    # 2. 概览：数字 + 目录 + 一张横跨几天的照片条
    photo_total = sum(len(_members(session, event.id)) for event in events)
    overview_photos = overview_ids[:3]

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
        opening = day_opening.get(day.id)
        day_blocks: list[dict] = [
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
        ]
        if opening is not None:
            day_blocks.append({"type": "photo", "assetId": opening.id, "slot": "full"})
        pages.append({"page_type": "day_opening", "blocks": day_blocks})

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
            photos = event_photos.get(event.id, [])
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

    # 4. 结束页：原来只有一句话，整页几乎空白。
    #    规则：结束页必须同时有「一句话 + 数字回顾 + 一张图」。
    #    有意呼应封面时复用封面图（deferred echo），这是排版设计，不是算法重复。
    closing_blocks: list[dict] = [
        {"type": "divider"},
        {
            "type": "lede",
            "text": {
                "text": copy.get("closing")
                or f"以上 {photo_total} 张照片，按拍摄时间与画面整理成 {len(events)} 段记录。",
                "fact_level": "inference" if copy.get("closing") else "fact",
            },
        },
        {
            "type": "facts",
            "items": [
                {"label": "天", "value": str(len(days))},
                {"label": "张照片", "value": str(photo_total)},
                {"label": "段记录", "value": str(len(events))},
            ],
        },
    ]
    echo = cover_asset[0] if (copy.get("closing_echo") and cover_asset) else closing_asset
    if echo is None:
        remaining = take([a for event in events for a in reps_of(event.id) if a.id not in used])
        echo = remaining[0] if remaining else None
    if echo is not None:
        closing_blocks.append({"type": "photo", "assetId": echo.id, "slot": "full"})
    pages.append({"page_type": "closing", "blocks": closing_blocks})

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
