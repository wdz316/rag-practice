"""生成合成旅行素材（带真实 EXIF/GPS），用于自动化测试与离线演示。

为什么需要：真实素材（PRD §13 的 20 组）由用户提供，但流水线必须能在没有真实素材时
也能回归。这里生成的图片带真 EXIF，因此走的是与真实照片完全相同的解析路径。

用法：
    python scripts/make_fixture_trips.py --out eval/fixtures/kyoto3d
"""

from __future__ import annotations

import argparse
import json
import re
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter


@dataclass
class Shot:
    file: str
    when: str | None = None          # 当地墙上时间 "2024-03-15T09:01:02"
    offset: str | None = "+09:00"
    lat: float | None = None
    lon: float | None = None
    seed: int = 0
    blur: bool = False
    flat: str | None = None          # "white" / "black" -> 纯色图
    duplicate_of: str | None = None  # 与哪个文件字节完全相同
    similar_to: str | None = None    # 视觉几乎一致（不同地点）
    variant: float = 0.0             # 像素整体偏移，用来制造「相似但不相同」
    note: str = ""
    tags: list[str] = field(default_factory=list)


def _image(shot: Shot, size: tuple[int, int] = (1200, 1600)) -> Image.Image:
    if shot.flat:
        color = (250, 250, 250) if shot.flat == "white" else (6, 6, 6)
        return Image.new("RGB", size, color)
    rng = np.random.default_rng(1000 + shot.seed)
    base = rng.random((40, 30, 3))
    # 低频结构 + 高频细节：避免纯噪声导致 pHash 无意义
    low = np.kron(base, np.ones((size[1] // 40, size[0] // 30, 1)))
    noise = rng.random(low.shape) * 24
    array = np.clip(low * 255 + noise + shot.variant, 0, 255).astype("uint8")
    image = Image.fromarray(array)
    if shot.blur:
        image = image.filter(ImageFilter.GaussianBlur(radius=12))
    return image


def _exif(shot: Shot) -> Image.Exif | None:
    if shot.when is None and shot.lat is None:
        return None
    exif = Image.Exif()
    exif[0x0110] = "FixtureCam 1"
    if shot.when is not None:
        exif[36867] = shot.when.replace("-", ":").replace("T", " ")
        if shot.offset:
            exif[36881] = shot.offset
    if shot.lat is not None and shot.lon is not None:
        gps = exif.get_ifd(0x8825)
        gps[1] = "N" if shot.lat >= 0 else "S"
        gps[2] = (abs(shot.lat), 0.0, 0.0)
        gps[3] = "E" if shot.lon >= 0 else "W"
        gps[4] = (abs(shot.lon), 0.0, 0.0)
    return exif


def build_kyoto3d() -> list[Shot]:
    shots: list[Shot] = []
    plan = [
        # (day, 起点时间, 张数, 间隔秒, 地点名, lat, lon, 备注)
        (1, "2024-03-15T09:01:02", 5, 70, "京都駅", 35.01160, 135.76810, "抵达"),
        (1, "2024-03-15T11:20:10", 4, 90, "ホテル", 35.00370, 135.77700, "入住"),
        (1, "2024-03-15T19:30:00", 4, 110, "夜の街", 35.00370, 135.77700, "夜间散步"),
        (2, "2024-03-16T08:20:00", 6, 45, "清水寺", 34.99490, 135.78500, "参观"),
        (2, "2024-03-16T12:10:00", 4, 80, "昼食", 34.99790, 135.78300, "午餐"),
        (2, "2024-03-16T15:40:00", 5, 95, "祇園", 35.00370, 135.77500, "街道漫步"),
        (3, "2024-03-17T10:15:00", 4, 120, "買い物", 35.00400, 135.76900, "购物"),
        (3, "2024-03-17T14:00:00", 3, 150, "京都駅", 35.01160, 135.76810, "返程"),
    ]
    seed = 0
    for day, start, count, step, place, lat, lon, note in plan:
        hour, minute, second = (int(part) for part in start[11:].split(":"))
        for index in range(count):
            total = hour * 3600 + minute * 60 + second + index * step
            when = f"{start[:10]}T{total // 3600:02d}:{(total % 3600) // 60:02d}:{total % 60:02d}"
            name = f"day{day}/IMG_{when.replace('-', '').replace(':', '').replace('T', '_')}_{place}.jpg"
            seed += 1
            shots.append(
                Shot(
                    file=name,
                    when=when,
                    offset="+09:00",
                    lat=lat,
                    lon=lon,
                    seed=seed,
                    note=note,
                    tags=[place],
                )
            )

    temple = next(shot for shot in shots if "清水寺" in shot.file)
    # 完全重复：字节级复制
    shots.append(Shot(file="day2/IMG_dup_of_temple.jpg", duplicate_of=temple.file, note="重复文件"))
    # 相似但不同地点：同一底图微调 + 6km 外坐标（验证「视觉相似不得跨地点合并」）
    shots.append(
        Shot(
            file="day3/IMG_similar_building_osaka.jpg",
            when="2024-03-17T16:30:00",
            offset="+09:00",
            lat=35.05000,
            lon=135.80000,
            seed=temple.seed,
            variant=7.0,
            similar_to=temple.file,
            note="不同地点的相似建筑",
        )
    )
    # 低画质但有纪念价值
    shots.append(
        Shot(
            file="day1/IMG_blurry_family.jpg",
            when="2024-03-15T21:05:00",
            offset="+09:00",
            lat=35.00370,
            lon=135.77700,
            seed=777,
            blur=True,
            note="轻微模糊的家庭合影",
        )
    )
    # 无任何 EXIF（社交平台下载）：无时间、无 GPS
    shots.append(Shot(file="unsorted/screenshot_1.jpg", seed=901, note="无 EXIF，无时间无 GPS"))
    shots.append(Shot(file="unsorted/screenshot_2.jpg", seed=902, note="无 EXIF，无时间无 GPS"))
    return shots


def _has_name_time(name: str) -> bool:
    return bool(re.search(r"\d{8}_\d{6}", name))


def write_trip(out: Path, shots: list[Shot], title: str) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    cache: dict[str, bytes] = {}
    manifest: dict = {"title": title, "shots": []}
    expected_by_file: dict[str, dict] = {}

    for shot in shots:
        path = out / shot.file
        path.parent.mkdir(parents=True, exist_ok=True)
        if shot.duplicate_of:
            source = out / shot.duplicate_of
            payload = source.read_bytes()
            path.write_bytes(payload)
            cache[shot.file] = payload
        else:
            image = _image(shot)
            exif = _exif(shot)
            if exif is None:
                image.save(path, format="JPEG", quality=88)
            else:
                image.save(path, format="JPEG", quality=88, exif=exif)

        if shot.duplicate_of:
            # 字节级副本：期望值与源文件完全一致
            expected = dict(expected_by_file[shot.duplicate_of])
            expected["duplicate_of"] = shot.duplicate_of
        else:
            expected = {
                "captured_local": shot.when,
                "time_source": "exif" if shot.when else "filename" if _has_name_time(shot.file) else "mtime",
                "has_gps": shot.lat is not None,
                "latitude": shot.lat,
                "longitude": shot.lon,
                "similar_to": shot.similar_to,
                "blurry": shot.blur,
            }
            expected_by_file[shot.file] = expected
        manifest["shots"].append({"file": shot.file, "note": shot.note, "expected": expected})

    # 一个假的 mp4：只用于验证魔数识别与「视频元数据降级」路径
    video = out / "day3/VID_20240317_140500.mp4"
    video.parent.mkdir(parents=True, exist_ok=True)
    video.write_bytes(b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 256)
    manifest["shots"].append(
        {
            "file": "day3/VID_20240317_140500.mp4",
            "note": "假视频容器头，仅验证类型识别",
            "expected": {"captured_local": None, "time_source": "filename", "has_gps": False},
        }
    )

    (out / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="生成合成旅行素材")
    parser.add_argument("--out", default="eval/fixtures/kyoto3d")
    parser.add_argument("--title", default="京都三日")
    args = parser.parse_args()
    out = Path(args.out)
    manifest = write_trip(out, build_kyoto3d(), args.title)
    print(f"generated {len(manifest['shots'])} assets -> {out}")
    print(f"manifest: {out / 'manifest.json'}")


if __name__ == "__main__":
    main()
