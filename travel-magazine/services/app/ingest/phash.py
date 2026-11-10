"""pHash（64 bit）：灰度 → 32×32 → DCT-II → 8×8 低频 → 中位数二值化。

只用于「视觉相似分组」与「代表图多样性」，不用于判定同一地点（PRD §5.4）。
"""

from __future__ import annotations

import numpy as np
from PIL import Image

PHASH_VERSION = "phash64-v1"
_SIZE = 32
_LOW = 8


def _dct_matrix(n: int) -> np.ndarray:
    k = np.arange(n)
    matrix = np.cos(np.pi * (2 * k[None, :] + 1) * k[:, None] / (2 * n)) * np.sqrt(2.0 / n)
    matrix[0, :] *= np.sqrt(0.5)
    return matrix


_DCT = _dct_matrix(_SIZE)


def phash64(image: Image.Image) -> str:
    gray = image.convert("L").resize((_SIZE, _SIZE), Image.Resampling.LANCZOS)
    pixels = np.asarray(gray, dtype=np.float64)
    coeffs = _DCT @ pixels @ _DCT.T
    block = coeffs[:_LOW, :_LOW].flatten()
    # 直流分量单独参与比较，但不参与中位数计算（否则会主导阈值）
    median = float(np.median(block[1:]))
    bits = block > median
    value = 0
    for bit in bits:
        value = (value << 1) | int(bit)
    return f"{value:016x}"


def hamming(a: str, b: str) -> int:
    return bin(int(a, 16) ^ int(b, 16)).count("1")


def distance_row(target: str, candidates: list[str]) -> list[int]:
    """批量 Hamming，供聚类使用。"""
    value = int(target, 16)
    return [bin(value ^ int(c, 16)).count("1") for c in candidates]
