"""文件内容哈希：流式，不整文件进内存。"""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import BinaryIO

CHUNK = 1024 * 1024


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fp:
        for chunk in iter(lambda: fp.read(CHUNK), b""):
            digest.update(chunk)
    return digest.hexdigest()


def sha256_stream(fp: BinaryIO) -> str:
    digest = hashlib.sha256()
    for chunk in iter(lambda: fp.read(CHUNK), b""):
        digest.update(chunk)
    return digest.hexdigest()
