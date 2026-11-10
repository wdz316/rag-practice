"""EXIF / GPS 提取。

原则（PRD §4.2）：
- 缺失就缺失，绝不为完整性编造。
- 时间来源分级：exif > video_meta > filename > mtime > unknown。
- GPS=(0,0) 视为无 GPS（大量设备会这样写未定位）。
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from PIL import Image

_EXIF_IFD = 0x8769
_GPS_IFD = 0x8825

_TAG_DATETIME_ORIGINAL = 36867
_TAG_OFFSET_ORIGINAL = 36881
_TAG_DATETIME_DIGITIZED = 36868
_TAG_MODEL = 272

_FILENAME_PATTERNS = (
    re.compile(r"(?P<y>\d{4})(?P<m>\d{2})(?P<d>\d{2})[_-](?P<H>\d{2})(?P<M>\d{2})(?P<S>\d{2})"),
    re.compile(r"(?P<y>\d{4})-(?P<m>\d{2})-(?P<d>\d{2})[ _T](?P<H>\d{2})[.:-](?P<M>\d{2})[.:-](?P<S>\d{2})"),
)


@dataclass(frozen=True)
class CaptureMeta:
    captured_at: str | None = None
    captured_local: str | None = None
    tz_offset_min: int | None = None
    time_source: str = "unknown"
    time_confidence: float = 0.0
    latitude: float | None = None
    longitude: float | None = None
    geo_source: str | None = None
    geo_confidence: float = 0.0
    width: int | None = None
    height: int | None = None
    camera_model: str | None = None


def _as_float(value: object) -> float | None:
    if isinstance(value, tuple) and len(value) == 2:
        num, den = value
        return float(num) / float(den) if den else None
    try:
        return float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None


def _parse_exif_datetime(raw: object) -> datetime | None:
    if not isinstance(raw, str):
        return None
    text = raw.strip().replace("\x00", "")
    for fmt in ("%Y:%m:%d %H:%M:%S", "%Y-%m-%d %H:%M:%S", "%Y:%m:%d %H:%M"):
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            continue
    return None


def _parse_offset(raw: object) -> int | None:
    """'+09:00' / '-0530' / '+09:00:00' -> 分钟。"""
    if not isinstance(raw, str):
        return None
    text = raw.strip().replace("\x00", "")
    match = re.match(r"^(?P<sign>[+-])(?P<h>\d{2}):?(?P<m>\d{2})", text)
    if not match:
        return None
    offset = int(match.group("h")) * 60 + int(match.group("m"))
    return -offset if match.group("sign") == "-" else offset


def _exif_value(exif, tag: int):  # noqa: ANN001
    if tag in exif:
        return exif[tag]
    return exif.get_ifd(_EXIF_IFD).get(tag)


def _gps_decimal(values, ref) -> float | None:  # noqa: ANN001
    if not values or len(values) < 3:
        return None
    degrees, minutes, seconds = (_as_float(v) for v in values[:3])
    if degrees is None or minutes is None or seconds is None:
        return None
    result = degrees + minutes / 60.0 + seconds / 3600.0
    if isinstance(ref, str) and ref.upper() in {"S", "W"}:
        result = -result
    return result


def _valid_gps(lat: float | None, lon: float | None) -> bool:
    if lat is None or lon is None:
        return False
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return False
    # 未定位设备常见的 (0,0) 占位，按无 GPS 处理
    return not (abs(lat) < 1e-6 and abs(lon) < 1e-6)


def parse_filename_time(file_name: str) -> datetime | None:
    for pattern in _FILENAME_PATTERNS:
        match = pattern.search(file_name)
        if not match:
            continue
        parts = match.groupdict()
        try:
            return datetime(
                int(parts["y"]), int(parts["m"]), int(parts["d"]),
                int(parts["H"]), int(parts["M"]), int(parts["S"]),
            )
        except ValueError:
            continue
    return None


def _to_utc_iso(local_dt: datetime, offset_min: int | None, trip_timezone: str | None) -> str | None:
    if offset_min is not None:
        return (local_dt - timedelta(minutes=offset_min)).replace(tzinfo=timezone.utc).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        )
    if trip_timezone:
        try:
            aware = local_dt.replace(tzinfo=ZoneInfo(trip_timezone))
            return aware.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        except (KeyError, ValueError):
            pass
    # 无任何时区线索：按「当地墙上时间≈UTC」排序用，但明确不声明偏移
    return local_dt.replace(tzinfo=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_capture_meta(
    path: Path,
    file_name: str,
    mtime_epoch: float,
    trip_timezone: str | None = None,
) -> CaptureMeta:
    local_dt: datetime | None = None
    offset_min: int | None = None
    time_source = "unknown"
    time_confidence = 0.0
    latitude: float | None = None
    longitude: float | None = None
    width: int | None = None
    height: int | None = None
    camera_model: str | None = None

    try:
        with Image.open(path) as img:
            width, height = img.size
            exif = img.getexif()
            raw_dt = _exif_value(exif, _TAG_DATETIME_ORIGINAL) or _exif_value(
                exif, _TAG_DATETIME_DIGITIZED
            )
            local_dt = _parse_exif_datetime(raw_dt)
            offset_min = _parse_offset(_exif_value(exif, _TAG_OFFSET_ORIGINAL))
            model = _exif_value(exif, _TAG_MODEL)
            if isinstance(model, str) and model.strip("\x00 "):
                camera_model = model.strip("\x00 ")
            if local_dt is not None:
                time_source, time_confidence = "exif", 1.0
            gps = exif.get_ifd(_GPS_IFD)
            if gps:
                lat = _gps_decimal(gps.get(2), gps.get(1))
                lon = _gps_decimal(gps.get(4), gps.get(3))
                if _valid_gps(lat, lon):
                    latitude, longitude = lat, lon
    except (OSError, ValueError):
        pass

    if local_dt is None:
        local_dt = parse_filename_time(file_name)
        if local_dt is not None:
            time_source, time_confidence = "filename", 0.8

    if local_dt is None:
        # 文件修改时间不是拍摄时间（拷贝/U 盘/云同步都会改写），只标记来源，不写 captured_at。
        # 对应红线 R6「未知保持未知」，素材进入待确认组，由阶段 2 交给用户处理。
        return CaptureMeta(
            captured_at=None,
            captured_local=None,
            tz_offset_min=None,
            time_source="mtime",
            time_confidence=0.2,
            latitude=latitude,
            longitude=longitude,
            geo_source="exif" if latitude is not None else None,
            geo_confidence=1.0 if latitude is not None else 0.0,
            width=width,
            height=height,
            camera_model=camera_model,
        )

    if time_source == "exif" and offset_min is None:
        # EXIF 只记了墙上时间，没有 OffsetTimeOriginal：
        # 用 trip 时区推断可以，但那是我们的假设，不是设备声明的事实 → 打折
        time_confidence = 0.9 if trip_timezone else 0.6

    captured_at = _to_utc_iso(local_dt, offset_min, trip_timezone)

    return CaptureMeta(
        captured_at=captured_at,
        captured_local=local_dt.strftime("%Y-%m-%dT%H:%M:%S"),
        tz_offset_min=offset_min,
        time_source=time_source,
        time_confidence=time_confidence,
        latitude=latitude,
        longitude=longitude,
        geo_source="exif" if latitude is not None else None,
        geo_confidence=1.0 if latitude is not None else 0.0,
        width=width,
        height=height,
        camera_model=camera_model,
    )
