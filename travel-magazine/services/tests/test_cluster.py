"""事件聚类与排版规则。用直接插库的合成素材，不依赖上传链路。"""

from __future__ import annotations

import uuid

from app.cluster.config import DEFAULT_CLUSTER_CONFIG as CONFIG
from app.cluster.segment import cluster_trip, period_of
from app.compose.magazine import compose_magazine
from app.db.models import Asset, Event, Trip
from tests.conftest import create_trip, register


def _asset(session, trip_id: str, local: str, phash: str, quality: float = 0.9) -> Asset:
    asset = Asset(
        trip_id=trip_id,
        file_name=f"IMG_{local.replace('-', '').replace(':', '')}.jpg",
        file_type="image",
        file_size=1024,
        mime_type="image/jpeg",
        file_hash=uuid.uuid4().hex,
        phash=phash,
        phash_version="phash64-v1",
        captured_at=f"{local[0:10]}T{local[11:19]}Z",
        captured_local=local,
        time_source="exif",
        time_confidence=1.0,
        quality_score=quality,
        is_primary=1,
        processing_status="analyzed",
    )
    session.add(asset)
    session.flush()
    return asset


def _trip(session, trip_id: str) -> Trip:
    return session.get(Trip, trip_id)


def test_period_boundaries():
    assert period_of("2020-12-02T02:00:00") == "深夜"
    assert period_of("2020-12-02T08:00:00") == "清晨"
    assert period_of("2020-12-02T10:30:00") == "上午"
    assert period_of("2020-12-02T13:00:00") == "中午"
    assert period_of("2020-12-02T16:00:00") == "下午"
    assert period_of("2020-12-02T18:00:00") == "傍晚"
    assert period_of("2020-12-02T22:30:00") == "晚上"


def test_dense_day_splits_by_time_gap(client, session):
    """一天 20 张、分成三簇：应得到 3 个事件。"""
    register(client)
    trip = create_trip(client)
    for index in range(7):
        _asset(session, trip["id"], f"2024-03-15T09:{index:02d}:00", f"{index:016x}")
    for index in range(7):
        _asset(session, trip["id"], f"2024-03-15T13:{index:02d}:00", f"{100 + index:016x}")
    for index in range(6):
        _asset(session, trip["id"], f"2024-03-15T19:{index:02d}:00", f"{200 + index:016x}")
    session.commit()

    stats = cluster_trip(session, _trip(session, trip["id"]), CONFIG)
    session.commit()
    assert stats["events"] == 3
    assert stats["days"] == 1
    events = list(session.query(Event).filter_by(trip_id=trip["id"]).all())
    assert {event.algorithm_version for event in events} == {"cluster-v1"}


def test_sparse_day_uses_period_grouping(client, session):
    """稀疏素材（每天 < 12 张）按半天成段，而不是切成一堆单张事件。"""
    register(client)
    trip = create_trip(client)
    _asset(session, trip["id"], "2024-03-15T12:41:00", "0" * 16)
    _asset(session, trip["id"], "2024-03-15T12:57:00", "1" * 16)
    _asset(session, trip["id"], "2024-03-15T13:41:00", "2" * 16)
    _asset(session, trip["id"], "2024-03-15T17:00:00", "3" * 16)
    _asset(session, trip["id"], "2024-03-15T22:29:00", "4" * 16)
    session.commit()

    stats = cluster_trip(session, _trip(session, trip["id"]), CONFIG)
    session.commit()
    # 中午 3 张（12:41/12:57/13:41）+ 下午 1 张（17:00）+ 晚上 1 张（22:29）
    assert stats["sparse_days"] == 1
    assert stats["events"] == 3
    events = session.query(Event).filter_by(trip_id=trip["id"]).all()
    assert {event.algorithm_version for event in events} == {"cluster-v1-sparse"}


def test_lone_photo_is_not_swallowed_by_a_distant_event(client, session):
    """回归：一天末尾的孤照曾被无脑并进 3.5 小时前的晚餐事件。"""
    register(client)
    trip = create_trip(client)
    for index in range(2):
        _asset(session, trip["id"], f"2024-03-15T19:{index:02d}:00", f"{index:016x}")
    _asset(session, trip["id"], "2024-03-15T23:30:00", "f" * 16)
    session.commit()

    trip_row = _trip(session, trip["id"])
    # 关掉稀疏模式，逼它走边界切分路径
    trip_row.cluster_config = {**trip_row.cluster_config, "sparse_day_max_assets": 1}
    session.commit()

    stats = cluster_trip(session, trip_row)
    session.commit()
    # 23:30 那张无法并入 19:xx（相隔 4.5 小时），应进「其他素材」而不是被吞掉
    assert stats["unplaced"] == 1
    assert stats["events"] == 1


def test_compose_produces_pages_and_dedupes_near_moments(client, session):
    register(client)
    trip = create_trip(client)
    # 同一分钟内 3 张（模拟连拍）+ 3 分钟后 1 张，全部高分
    for index in range(3):
        _asset(session, trip["id"], f"2024-03-15T12:00:{index * 10:02d}", f"{index:016x}", quality=0.95)
    _asset(session, trip["id"], "2024-03-15T12:03:00", "9" * 16, quality=0.94)
    session.commit()

    trip_row = _trip(session, trip["id"])
    cluster_trip(session, trip_row)
    session.commit()

    document = compose_magazine(session, trip_row, copy={"trip_title": "测试", "cover_ref": "d1e1"})
    session.commit()
    assert document.page_count >= 4

    from app.db.models import MagazinePage

    pages = (
        session.query(MagazinePage)
        .filter_by(document_id=document.id)
        .order_by(MagazinePage.page_index)
        .all()
    )
    assert [page.page_type for page in pages][:2] == ["cover", "overview"]

    # 事件页最多 3 张图（1 大 + 2 小），且不会把同一分钟的多张全塞上去
    event_pages = [page for page in pages if page.page_type == "event_spread"]
    assert event_pages
    for page in event_pages:
        photos = [block for block in page.blocks if block["type"] == "photo"]
        grids = [block for block in page.blocks if block["type"] == "photoGrid"]
        assert len(photos) <= 1
        assert sum(len(grid["assetIds"]) for grid in grids) <= 2


def _photo_ids(pages) -> list[str]:
    ids: list[str] = []
    for page in pages:
        for block in page.blocks:
            if block.get("assetId"):
                ids.append(block["assetId"])
            ids.extend(block.get("assetIds") or [])
    return ids


def test_photo_budget_has_no_accidental_repeats(client, session):
    """同一张照片在整本杂志里只出现一次（封面/日开篇/事件页共用一份预算）。"""
    import hashlib

    def phash(seed: str) -> str:
        # 用哈希造出彼此距离足够大的假指纹；递增小整数会让「差异下限」把它们全过滤掉
        return hashlib.md5(seed.encode()).hexdigest()[:16]

    register(client)
    trip = create_trip(client)
    # 三天，每天两个事件、每个事件 3 张，确保有足够素材
    for day in range(1, 4):
        for cluster in range(2):
            base = 8 if cluster == 0 else 15
            for k in range(3):
                _asset(
                    session,
                    trip["id"],
                    f"2024-03-{day + 14:02d}T{base:02d}:{k * 5:02d}:00",
                    phash(f"{day}-{cluster}-{k}"),
                )
    session.commit()

    trip_row = _trip(session, trip["id"])
    cluster_trip(session, trip_row)
    session.commit()
    document = compose_magazine(session, trip_row)
    session.commit()

    from app.db.models import MagazinePage

    pages = (
        session.query(MagazinePage)
        .filter_by(document_id=document.id)
        .order_by(MagazinePage.page_index)
        .all()
    )
    ids = _photo_ids(pages)
    duplicates = {asset_id for asset_id in ids if ids.count(asset_id) > 1}
    assert duplicates == set()
    # 结束页必须有实质内容：一段话 + 数字 + 一张图
    closing = pages[-1]
    assert closing.page_type == "closing"
    kinds = {block["type"] for block in closing.blocks}
    assert {"lede", "facts", "photo"} <= kinds


def test_declared_echo_allows_one_intentional_repeat(client, session):
    """有意呼应（封面 ↔ 结束页）需要文案显式声明，属于排版设计而不是算法重复。"""
    import hashlib

    register(client)
    trip = create_trip(client)
    for day in range(1, 3):
        for k in range(3):
            _asset(
                session,
                trip["id"],
                f"2024-03-{day + 14:02d}T10:{k * 5:02d}:00",
                hashlib.md5(f"echo-{day}-{k}".encode()).hexdigest()[:16],
            )
    session.commit()

    trip_row = _trip(session, trip["id"])
    cluster_trip(session, trip_row)
    session.commit()
    document = compose_magazine(session, trip_row, copy={"closing_echo": True})
    session.commit()

    from app.db.models import MagazinePage

    pages = (
        session.query(MagazinePage)
        .filter_by(document_id=document.id)
        .order_by(MagazinePage.page_index)
        .all()
    )
    cover_photo = next(b["assetId"] for b in pages[0].blocks if b["type"] == "photo")
    closing_ids = _photo_ids([pages[-1]])
    assert closing_ids == [cover_photo]
    ids = _photo_ids(pages)
    assert ids.count(cover_photo) == 2  # 仅封面与结束页各一次
