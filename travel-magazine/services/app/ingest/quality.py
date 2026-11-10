"""画质分析：分辨率 / 清晰度 / 曝光 / 可用性。

输出仅作辅助指标（PRD §4.5）：低分不等于无价值，绝不因此排除素材。
四路都归一化到 0..1，权重集中在 WEIGHTS，便于调参。
"""

from __future__ import annotations

import math

import numpy as np
from PIL import Image, ImageOps

WEIGHTS = {"resolution": 0.25, "sharpness": 0.40, "exposure": 0.20, "usability": 0.15}

_SHARP_EDGE = 1024  # 清晰度在统一长边下测量，阈值才稳定
_SHARP_LOG_LOW = 1.0
_SHARP_LOG_HIGH = 3.0
_CLIP_LOW = 8
_CLIP_HIGH = 247
_CLIP_TOLERANCE = 0.25


def _clamp01(value: float) -> float:
    return max(0.0, min(1.0, value))


def laplacian_variance(gray: np.ndarray) -> float:
    if gray.shape[0] < 3 or gray.shape[1] < 3:
        return 0.0
    center = -4.0 * gray[1:-1, 1:-1]
    neighbors = (
        gray[:-2, 1:-1] + gray[2:, 1:-1] + gray[1:-1, :-2] + gray[1:-1, 2:]
    )
    return float((center + neighbors).var())


def analyze(image: Image.Image) -> dict[str, float]:
    upright = ImageOps.exif_transpose(image)
    width, height = upright.size

    work = upright.convert("L")
    scale = _SHARP_EDGE / max(width, height)
    if scale < 1:
        work = work.resize(
            (max(1, round(width * scale)), max(1, round(height * scale))),
            Image.Resampling.LANCZOS,
        )
    gray = np.asarray(work, dtype=np.float64)

    variance = laplacian_variance(gray)
    if variance <= 0:
        sharpness = 0.0
    else:
        sharpness = _clamp01((math.log10(variance) - _SHARP_LOG_LOW) / (_SHARP_LOG_HIGH - _SHARP_LOG_LOW))

    hist = np.bincount(gray.astype(np.uint8).ravel(), minlength=256).astype(np.float64)
    total = hist.sum() or 1.0
    clipped = (hist[:_CLIP_LOW].sum() + hist[_CLIP_HIGH + 1 :].sum()) / total
    clip_score = 1.0 - _clamp01(clipped / _CLIP_TOLERANCE)
    mean_luma = float((np.arange(256) * hist).sum() / total)
    mean_score = 1.0 - _clamp01(abs(mean_luma - 128.0) / 128.0) * 0.6
    exposure = _clamp01(0.6 * clip_score + 0.4 * mean_score)

    resolution = _clamp01(min(width, height) / 1080.0)
    flat = float(gray.std()) < 3.0
    usability = 0.0 if flat else (1.0 if min(width, height) >= 720 else 0.5)

    total_score = (
        WEIGHTS["resolution"] * resolution
        + WEIGHTS["sharpness"] * sharpness
        + WEIGHTS["exposure"] * exposure
        + WEIGHTS["usability"] * usability
    )

    return {
        "resolution": round(resolution, 4),
        "sharpness": round(sharpness, 4),
        "exposure": round(exposure, 4),
        "usability": round(usability, 4),
        "total": round(_clamp01(total_score), 4),
    }
