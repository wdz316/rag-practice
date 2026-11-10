"""阶段 1 核心：素材入库流水线。"""

from __future__ import annotations

import hashlib
from pathlib import Path

from sqlalchemy import select

from app.core.storage import get_store, orig_key
from app.db.models import Asset, AssetFile, Job, StorageObject, Trip
from tests.conftest import create_trip, drain_worker, fresh, register, upload


def test_upload_then_worker_extracts_everything(client, jpeg_factory, session):
    register(client)
    trip = create_trip(client)
    path = jpeg_factory("IMG_20240315_142233.jpg")

    result = upload(client, trip["id"], path)
    assert result["status"] == 201, result
    asset_id = result["body"]["id"]
    assert result["body"]["status"] == "uploaded"

    # 上传只落库 + 入队，重活交给 worker
    assert drain_worker() == 1

    fresh(session)
    asset = session.get(Asset, asset_id)
    assert asset.processing_status == "analyzed"
    assert asset.captured_local == "2024-03-15T14:22:33"
    assert asset.captured_at == "2024-03-15T05:22:33Z"  # +09:00 换算 UTC
    assert asset.captured_tz_offset_min == 540
    assert asset.time_source == "exif"
    assert asset.time_confidence == 1.0
    assert asset.latitude is not None and abs(asset.latitude - 35.0116) < 1e-6
    assert asset.longitude is not None and abs(asset.longitude - 135.7681) < 1e-6
    assert asset.camera_model == "TestCam 9000"
    assert asset.phash and len(asset.phash) == 16
    assert asset.phash_version == "phash64-v1"
    assert asset.quality_score is not None and 0 < asset.quality_score <= 1
    assert set(asset.quality_breakdown) >= {"resolution", "sharpness", "exposure", "usability", "total"}
    assert (asset.width, asset.height) == (900, 1200)

    kinds = {
        row.kind
        for row in session.scalars(select(AssetFile).where(AssetFile.asset_id == asset_id))
    }
    assert kinds == {"original", "thumb_320", "thumb_1024", "thumb_2048"}

    store = get_store()
    for row in session.scalars(select(AssetFile).where(AssetFile.asset_id == asset_id)):
        assert store.exists(row.storage_key), row.storage_key
    assert store.exists(orig_key(trip["id"], asset.file_hash, "IMG_20240315_142233.jpg"))


def test_original_bytes_are_immutable(client, jpeg_factory, session):
    register(client)
    trip = create_trip(client)
    path = jpeg_factory("IMG_20240315_142233.jpg")
    before = hashlib.sha256(path.read_bytes()).hexdigest()

    asset_id = upload(client, trip["id"], path)["body"]["id"]
    drain_worker()

    asset = session.get(Asset, asset_id)
    original = session.scalar(
        select(AssetFile).where(AssetFile.asset_id == asset_id, AssetFile.kind == "original")
    )
    store = get_store()
    with store.open(original.storage_key) as fp:
        after = hashlib.sha256(fp.read()).hexdigest()
    assert after == before == asset.file_hash


def test_duplicate_upload_shares_storage_and_skips_reanalysis(client, jpeg_factory, session):
    register(client)
    trip = create_trip(client)
    path = jpeg_factory("IMG_20240315_142233.jpg")

    first = upload(client, trip["id"], path)["body"]["id"]
    drain_worker()
    second = upload(client, trip["id"], path, name="copy-of-same.jpg")["body"]

    fresh(session)
    duplicate = session.get(Asset, second["id"])
    session.refresh(duplicate)
    original_asset = session.get(Asset, first)
    session.refresh(original_asset)

    assert duplicate.file_hash == original_asset.file_hash
    assert duplicate.is_primary == 0
    assert duplicate.processing_status == "analyzed"  # 复用 keeper 结果，不再排队
    assert duplicate.phash == original_asset.phash
    assert duplicate.quality_score == original_asset.quality_score

    # 同一份原文件只落一次盘，ref_count 记两次引用
    obj = session.get(StorageObject, orig_key(trip["id"], duplicate.file_hash, "IMG_20240315_142233.jpg"))
    assert obj is not None and obj.ref_count == 2

    # 重复文件不产生额外的分析任务
    queued = session.scalars(select(Job).where(Job.type == "asset.ingest")).all()
    assert len(queued) == 1

    # 重复关系被记录下来（但不删除任何素材）
    assert duplicate.duplicate_group_id is not None
    assert duplicate.duplicate_group_id == original_asset.duplicate_group_id
    summary = client.get(f"/api/trips/{trip['id']}").json()["summary"]
    assert summary["duplicate_groups"] == 1
    assert summary["assets"] == 2


def test_duplicate_uploaded_before_worker_still_forms_one_group(client, jpeg_factory, session):
    """回归：上传很快、worker 有延迟时，重复判定不能因为 keeper 还没分析完而漏掉。"""
    register(client)
    trip = create_trip(client)
    path = jpeg_factory("IMG_20240315_142233.jpg")

    first = upload(client, trip["id"], path)["body"]["id"]
    second = upload(client, trip["id"], path, name="same-photo-different-name.jpg")["body"]["id"]

    summary = client.get(f"/api/trips/{trip['id']}").json()["summary"]
    assert summary["assets"] == 2
    assert summary["duplicate_groups"] == 1

    drain_worker()

    fresh(session)
    one = session.get(Asset, first)
    two = session.get(Asset, second)
    assert one.processing_status == "analyzed"
    assert two.processing_status == "analyzed"
    assert two.is_primary == 0
    assert one.phash == two.phash
    assert one.duplicate_group_id == two.duplicate_group_id


def test_video_reaches_terminal_state_so_ui_stops_polling(client, tmp_path):
    register(client)
    trip = create_trip(client)
    path = tmp_path / "VID_20240317_140500.mp4"
    path.write_bytes(b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 256)

    with open(path, "rb") as fp:
        assert client.post(
            f"/api/trips/{trip['id']}/assets",
            files={"file": (path.name, fp, "video/mp4")},
        ).status_code == 201
    drain_worker()

    summary = client.get(f"/api/trips/{trip['id']}").json()["summary"]
    assert summary["processing"] == 0
    assert summary["videos"] == 1


def test_replaying_ingest_job_is_idempotent(client, jpeg_factory, session):
    register(client)
    trip = create_trip(client)
    asset_id = upload(client, trip["id"], jpeg_factory())["body"]["id"]
    drain_worker()

    fresh(session)
    before = session.get(Asset, asset_id)
    before_phash = before.phash

    from app.services.ingest import ingest_asset

    fresh(session)
    result = ingest_asset(session, asset_id)
    session.commit()
    assert result.get("skipped") is True

    fresh(session)
    after = session.get(Asset, asset_id)
    assert after.phash == before_phash


def test_burst_frames_are_grouped_as_similar_but_not_deleted(client, jpeg_factory, session):
    """连拍：字节不同、画面几乎一样 → 相似组，但三张都要在、一张都不能少。"""
    register(client)
    trip = create_trip(client)
    paths = [
        jpeg_factory(f"IMG_20240315_142233_Burst0{index}.jpg", seed=42, variant=float(index))
        for index in range(1, 4)
    ]
    ids = [upload(client, trip["id"], path)["body"]["id"] for path in paths]
    drain_worker()

    fresh(session)
    assets = [session.get(Asset, asset_id) for asset_id in ids]
    group_ids = {asset.similarity_group_id for asset in assets}
    assert len(group_ids) == 1 and None not in group_ids
    assert all(asset.processing_status == "analyzed" for asset in assets)

    summary = client.get(f"/api/trips/{trip['id']}").json()["summary"]
    assert summary["assets"] == 3  # 一张都没删
    assert summary["similar_groups"] == 1
    assert summary["duplicate_groups"] == 0  # 不是完全重复

    items = client.get(f"/api/trips/{trip['id']}/assets").json()["items"]
    assert {item["similar_group_size"] for item in items} == {3}


def test_unrelated_photos_do_not_form_similar_group(client, jpeg_factory):
    register(client)
    trip = create_trip(client)
    for index, seed in enumerate((1, 2, 3)):
        upload(client, trip["id"], jpeg_factory(f"IMG_20240315_14223{index}.jpg", seed=seed))
    drain_worker()

    items = client.get(f"/api/trips/{trip['id']}/assets").json()["items"]
    assert {item["similar_group_size"] for item in items} == {0}
    assert client.get(f"/api/trips/{trip['id']}").json()["summary"]["similar_groups"] == 0


def test_similar_grouping_is_idempotent_and_threshold_driven(client, jpeg_factory, session):
    register(client)
    trip = create_trip(client)
    for index in range(3):
        upload(client, trip["id"], jpeg_factory(f"IMG_20240315_14223{index}.jpg", seed=7, variant=float(index)))
    # 一张完全无关的图：用来证明阈值改动真的会改变分组结果
    upload(client, trip["id"], jpeg_factory("IMG_20240315_150000.jpg", seed=99))
    drain_worker()

    from app.analyze.similar import rebuild_similar_groups

    fresh(session)
    trip_row = session.get(Trip, trip["id"])
    first = rebuild_similar_groups(session, trip_row)
    session.commit()
    second = rebuild_similar_groups(session, trip_row)
    session.commit()
    assert first["groups"] == 1 and second["groups"] == 1  # 幂等
    assert first["grouped_assets"] == second["grouped_assets"] == 3
    assert first["pairs"] == second["pairs"]

    # 阈值必须真的生效：放到 64（任意两张都会被判「相似」）→ 无关图也被并进来
    fresh(session)
    trip_row = session.get(Trip, trip["id"])
    trip_row.cluster_config = {**trip_row.cluster_config, "phash_threshold": 64}
    session.commit()
    loose = rebuild_similar_groups(session, trip_row)
    session.commit()
    assert loose["groups"] == 1
    assert loose["grouped_assets"] == 4

    # 收回默认阈值 → 无关图回到组外
    fresh(session)
    trip_row = session.get(Trip, trip["id"])
    trip_row.cluster_config = {**trip_row.cluster_config, "phash_threshold": 8}
    session.commit()
    strict = rebuild_similar_groups(session, trip_row)
    session.commit()
    assert strict["groups"] == 1
    assert strict["grouped_assets"] == 3


def test_exact_duplicate_is_not_counted_as_similar(client, jpeg_factory, session):
    register(client)
    trip = create_trip(client)
    path = jpeg_factory("IMG_20240315_142233.jpg")
    upload(client, trip["id"], path)
    upload(client, trip["id"], path, name="same-bytes.jpg")
    drain_worker()

    summary = client.get(f"/api/trips/{trip['id']}").json()["summary"]
    assert summary["assets"] == 2
    assert summary["duplicate_groups"] == 1
    assert summary["similar_groups"] == 0  # 完全重复不重复计为相似


def test_missing_exif_keeps_unknown_instead_of_guessing(client, jpeg_factory, session):
    register(client)
    trip = create_trip(client)
    path = jpeg_factory("screenshot_1.jpg", when=None, lat=None, lon=None)

    asset_id = upload(client, trip["id"], path)["body"]["id"]
    drain_worker()

    fresh(session)
    asset = session.get(Asset, asset_id)
    assert asset.captured_at is None
    assert asset.captured_local is None
    assert asset.time_source == "mtime"
    assert asset.time_confidence < 0.5
    assert asset.latitude is None and asset.longitude is None
    assert asset.processing_status == "analyzed"  # 仍然被处理，只是时间未知

    detail = client.get(f"/api/trips/{trip['id']}").json()
    assert detail["summary"]["no_time"] == 1
    assert detail["summary"]["no_gps"] == 1
    assert detail["summary"]["images"] == 1


def test_filename_time_is_used_when_exif_missing(client, jpeg_factory, session):
    register(client)
    trip = create_trip(client)
    path = jpeg_factory("PXL_20240315_142233001.jpg", when=None, lat=None, lon=None)

    asset_id = upload(client, trip["id"], path)["body"]["id"]
    drain_worker()

    fresh(session)
    asset = session.get(Asset, asset_id)
    assert asset.time_source == "filename"
    assert asset.captured_local == "2024-03-15T14:22:33"
    assert asset.captured_tz_offset_min is None  # 不虚构偏移
    assert 0 < asset.time_confidence < 1


def test_blurry_and_flat_images_are_kept_not_dropped(client, jpeg_factory, session):
    register(client)
    trip = create_trip(client)
    sharp = jpeg_factory("sharp.jpg", seed=11)
    blurry = jpeg_factory("blurry.jpg", seed=11, blur=True)
    flat = jpeg_factory("flat.jpg", flat=True)

    ids = {name: upload(client, trip["id"], path)["body"]["id"] for name, path in
           {"sharp": sharp, "blurry": blurry, "flat": flat}.items()}
    drain_worker()

    scores = {}
    for name, asset_id in ids.items():
        asset = session.get(Asset, asset_id)
        session.refresh(asset)
        assert asset.processing_status == "analyzed"
        scores[name] = asset.quality_score

    assert scores["blurry"] < scores["sharp"]
    assert scores["flat"] < scores["blurry"]

    summary = client.get(f"/api/trips/{trip['id']}/assets").json()["summary"]
    assert summary["assets"] == 3  # 低分不代表被删除


def test_video_is_accepted_with_degraded_metadata(client, tmp_path, session):
    register(client)
    trip = create_trip(client)
    path = tmp_path / "VID_20240317_140500.mp4"
    path.write_bytes(b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 512)

    with open(path, "rb") as fp:
        response = client.post(
            f"/api/trips/{trip['id']}/assets",
            files={"file": (path.name, fp, "video/mp4")},
        )
    assert response.status_code == 201, response.text
    asset_id = response.json()["id"]
    drain_worker()

    fresh(session)
    asset = session.get(Asset, asset_id)
    assert asset.file_type == "video"
    assert asset.processing_status == "ingested"  # 无 ffmpeg：不假装分析过
    assert asset.quality_score is None
    assert asset.time_source == "filename"


def test_non_media_file_is_rejected_without_touching_storage(client, tmp_path, session):
    register(client)
    trip = create_trip(client)
    path = tmp_path / "not-a-photo.jpg"
    path.write_bytes(b"MZ\x90\x00this is an executable, not a jpeg")

    with open(path, "rb") as fp:
        response = client.post(
            f"/api/trips/{trip['id']}/assets",
            files={"file": (path.name, fp, "image/jpeg")},
        )
    assert response.status_code == 415
    assert session.scalar(select(StorageObject)) is None
    assert session.scalar(select(Asset)) is None


def test_oversized_upload_is_rejected(client, tmp_path, monkeypatch):
    from dataclasses import replace

    from app.core.config import get_settings

    register(client)
    trip = create_trip(client)
    # 配置是 frozen dataclass，测试里替换整个函数返回值而不是改字段
    monkeypatch.setattr(
        "app.api.trips.get_settings", lambda: replace(get_settings(), max_upload_bytes=1024)
    )

    path = tmp_path / "big.jpg"
    path.write_bytes(b"\xff\xd8\xff" + b"\x00" * 4096)
    with open(path, "rb") as fp:
        response = client.post(
            f"/api/trips/{trip['id']}/assets",
            files={"file": (path.name, fp, "image/jpeg")},
        )
    assert response.status_code == 413


def test_assets_are_listed_in_chronological_order_with_unknown_last(client, jpeg_factory):
    register(client)
    trip = create_trip(client)
    later = jpeg_factory("IMG_20240316_100000.jpg", when="2024:03:16 10:00:00")
    earlier = jpeg_factory("IMG_20240315_090000.jpg", when="2024:03:15 09:00:00")
    unknown = jpeg_factory("unsorted_photo.jpg", when=None, lat=None, lon=None)

    for path in (later, unknown, earlier):
        upload(client, trip["id"], path)
    drain_worker()

    items = client.get(f"/api/trips/{trip['id']}/assets").json()["items"]
    assert [item["file_name"] for item in items] == [
        "IMG_20240315_090000.jpg",
        "IMG_20240316_100000.jpg",
        "unsorted_photo.jpg",
    ]
