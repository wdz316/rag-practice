"""按文件魔数识别真实类型，不信扩展名与前端 MIME。"""

from __future__ import annotations

import struct
from pathlib import Path


class UnsupportedFileType(ValueError):
    pass


_HEIC_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1", b"heif"}
_MP4_BRANDS = {b"isom", b"iso2", b"mp41", b"mp42", b"avc1", b"dash", b"M4V "}
_MOV_BRANDS = {b"qt  "}


def sniff(path: Path) -> tuple[str, str]:
    """返回 (file_type, mime_type)。无法识别则抛 UnsupportedFileType。"""
    with open(path, "rb") as fp:
        head = fp.read(32)

    if head.startswith(b"\xff\xd8\xff"):
        return "image", "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image", "image/png"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image", "image/webp"

    if len(head) >= 12 and head[4:8] == b"ftyp":
        brand = head[8:12]
        if brand in _HEIC_BRANDS:
            return "image", "image/heic"
        if brand in _MOV_BRANDS:
            return "video", "video/quicktime"
        if brand in _MP4_BRANDS:
            return "video", "video/mp4"
        # ftyp 但不认识的品牌：按扩展名兜底判断是否视频容器
        raise UnsupportedFileType(f"未知 ftyp 品牌: {brand!r}")

    raise UnsupportedFileType("不是受支持的图片或视频文件")


def declared_size_matches(path: Path, expected: int | None = None) -> int:
    size = path.stat().st_size
    if expected is not None and size != expected:
        raise ValueError(f"文件大小不符: 期望 {expected}, 实际 {size}")
    return size


__all__ = ["UnsupportedFileType", "sniff", "declared_size_matches", "struct"]
