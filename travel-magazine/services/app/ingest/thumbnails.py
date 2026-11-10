"""缩略图生成：内容寻址、剥离全部元数据（GPS 绝不随图外泄）。"""

from __future__ import annotations

import hashlib
import io

from PIL import Image, ImageOps

from app.core.storage import ObjectStore, derived_key

# 规格与用途见 docs/03-media-pipeline.md §6
_THUMB_QUALITY = {320: 78, 1024: 80, 2048: 85}
THUMB_KINDS = ("thumb_320", "thumb_1024", "thumb_2048")

# 唯一允许发给模型的规格（红线 R5）
MODEL_INPUT_KINDS = frozenset({"thumb_1024", "poster"})


def kind_for_size(size: int) -> str:
    return f"thumb_{size}"


def render_variant(image: Image.Image, long_edge: int) -> tuple[bytes, int, int]:
    upright = ImageOps.exif_transpose(image)
    if upright.mode not in ("RGB", "L"):
        upright = upright.convert("RGB")
    copy = upright.copy()
    copy.thumbnail((long_edge, long_edge), Image.Resampling.LANCZOS)
    buffer = io.BytesIO()
    # 不传 exif/icc_profile => 派生图不含任何元数据
    copy.save(buffer, format="WEBP", quality=_THUMB_QUALITY.get(long_edge, 80), method=4)
    return buffer.getvalue(), copy.width, copy.height


def generate_for_asset(
    store: ObjectStore,
    src_key: str,
    sha256: str,
    sizes: tuple[int, ...],
) -> list[dict]:
    """返回 [{kind, key, width, height, bytes}]；同一内容只落一份文件。"""
    results: list[dict] = []
    with store.open(src_key) as fp:
        with Image.open(fp) as image:
            image.load()
            for size in sizes:
                kind = kind_for_size(size)
                key = derived_key(sha256, kind)
                if store.exists(key):
                    with store.open(key) as existing:
                        raw = existing.read()
                    width, height = Image.open(io.BytesIO(raw)).size
                    results.append(
                        {
                            "kind": kind,
                            "key": key,
                            "width": width,
                            "height": height,
                            "bytes": len(raw),
                            "sha256": hashlib.sha256(raw).hexdigest(),
                        }
                    )
                    continue
                payload, width, height = render_variant(image, size)
                written = store.put_bytes(key, payload)
                results.append(
                    {
                        "kind": kind,
                        "key": key,
                        "width": width,
                        "height": height,
                        "bytes": written,
                        "sha256": hashlib.sha256(payload).hexdigest(),
                    }
                )
    return results
