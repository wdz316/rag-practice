"""图像算法的纯函数测试：不依赖数据库与网络。"""

from __future__ import annotations

import numpy as np
from PIL import Image, ImageFilter

from app.ingest import phash as phash_mod
from app.ingest import quality as quality_mod
from app.ingest.exif import parse_filename_time, read_capture_meta
from app.ingest.mime import UnsupportedFileType, sniff
from tests.conftest import make_jpeg


def _image(seed: int = 1, size: tuple[int, int] = (600, 800)) -> Image.Image:
    rng = np.random.default_rng(seed)
    base = rng.random((30, 24, 3))
    low = np.kron(base, np.ones((size[1] // 30, size[0] // 24, 1)))
    return Image.fromarray(np.clip(low * 255 + rng.random(low.shape) * 18, 0, 255).astype("uint8"))


def test_phash_is_stable_and_discriminative():
    first = phash_mod.phash64(_image(seed=1))
    again = phash_mod.phash64(_image(seed=1))
    other = phash_mod.phash64(_image(seed=2))

    assert len(first) == 16
    assert phash_mod.hamming(first, again) == 0
    assert phash_mod.hamming(first, other) > 8


def test_phash_survives_resize_but_not_content_change():
    image = _image(seed=5)
    resized = image.resize((300, 400), Image.Resampling.LANCZOS)
    assert phash_mod.hamming(phash_mod.phash64(image), phash_mod.phash64(resized)) <= 4


def test_sharpness_orders_images_correctly():
    sharp = quality_mod.analyze(_image(seed=3))
    blurry = quality_mod.analyze(_image(seed=3).filter(ImageFilter.GaussianBlur(radius=14)))
    assert sharp["sharpness"] > blurry["sharpness"]
    assert sharp["total"] > blurry["total"]


def test_flat_and_overexposed_images_score_low_on_exposure():
    white = quality_mod.analyze(Image.new("RGB", (800, 600), (255, 255, 255)))
    black = quality_mod.analyze(Image.new("RGB", (800, 600), (0, 0, 0)))
    normal = quality_mod.analyze(_image(seed=4))
    assert white["exposure"] < normal["exposure"]
    assert black["exposure"] < normal["exposure"]
    assert white["usability"] == 0.0
    assert white["total"] < normal["total"]


def test_low_resolution_is_scored_but_not_rejected():
    small = quality_mod.analyze(_image(seed=6, size=(200, 150)))
    assert small["resolution"] < 0.3
    assert 0 <= small["total"] <= 1


def test_filename_time_patterns():
    assert str(parse_filename_time("IMG_20240315_142233.jpg")) == "2024-03-15 14:22:33"
    assert str(parse_filename_time("PXL_20240315_142233001.jpg")) == "2024-03-15 14:22:33"
    assert str(parse_filename_time("Screenshot_20240315-142233.png")) == "2024-03-15 14:22:33"
    assert parse_filename_time("beach.jpg") is None


def test_exif_time_gps_and_unknown_handling(tmp_path):
    path = make_jpeg(tmp_path / "IMG_20240315_142233.jpg", lat=34.9949, lon=135.7850)
    meta = read_capture_meta(path, "IMG_20240315_142233.jpg", mtime_epoch=0.0)
    assert meta.time_source == "exif"
    assert meta.captured_local == "2024-03-15T14:22:33"
    assert meta.captured_at == "2024-03-15T05:22:33Z"
    assert meta.tz_offset_min == 540
    assert meta.latitude is not None and abs(meta.latitude - 34.9949) < 1e-6
    assert meta.geo_source == "exif"

    bare = make_jpeg(tmp_path / "no_meta.jpg", when=None, lat=None, lon=None)
    bare_meta = read_capture_meta(bare, "no_meta.jpg", mtime_epoch=0.0)
    assert bare_meta.captured_at is None
    assert bare_meta.captured_local is None
    assert bare_meta.time_source == "mtime"
    assert bare_meta.latitude is None


def test_zero_zero_gps_is_treated_as_missing(tmp_path):
    path = make_jpeg(tmp_path / "gps_zero.jpg", lat=0.0, lon=0.0)
    meta = read_capture_meta(path, "gps_zero.jpg", mtime_epoch=0.0)
    assert meta.latitude is None and meta.longitude is None


def test_trip_timezone_applied_when_exif_has_no_offset(tmp_path):
    path = make_jpeg(tmp_path / "IMG_20240315_142233.jpg", offset=None)
    meta_utc = read_capture_meta(path, "IMG_20240315_142233.jpg", mtime_epoch=0.0)
    assert meta_utc.captured_at == "2024-03-15T14:22:33Z"
    assert meta_utc.time_confidence == 0.6  # 无偏移、无时区：不假装精确

    meta_tokyo = read_capture_meta(
        path, "IMG_20240315_142233.jpg", mtime_epoch=0.0, trip_timezone="Asia/Tokyo"
    )
    assert meta_tokyo.captured_at == "2024-03-15T05:22:33Z"
    assert meta_tokyo.tz_offset_min is None
    # 用 trip 时区推断偏移是假设，不是设备声明的事实 → 置信度打折但仍高于无时区
    assert meta_tokyo.time_confidence == 0.9
    assert meta_tokyo.time_confidence > meta_utc.time_confidence


def test_mime_sniffing_rejects_disguised_files(tmp_path):
    jpeg = make_jpeg(tmp_path / "a.jpg")
    assert sniff(jpeg) == ("image", "image/jpeg")

    png = tmp_path / "b.png"
    Image.new("RGB", (8, 8)).save(png, format="PNG")
    assert sniff(png) == ("image", "image/png")

    video = tmp_path / "c.mp4"
    video.write_bytes(b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 64)
    assert sniff(video) == ("video", "video/mp4")

    fake = tmp_path / "d.jpg"
    fake.write_bytes(b"#!/bin/sh\necho hi\n")
    try:
        sniff(fake)
    except UnsupportedFileType:
        pass
    else:  # pragma: no cover
        raise AssertionError("伪装文件必须被拒绝")
