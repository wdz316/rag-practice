"""对象存储抽象。

开发态用本地磁盘；上线切 S3/R2 只需实现同一个 ObjectStore 协议，业务代码不变。
key 布局刻意分区：`trips/{trip}/orig/...` 与 `derived/...`，便于「只允许把 derived 发给模型」
这条红线用静态断言检查。
"""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import BinaryIO, Protocol, runtime_checkable

from app.core.config import get_settings

_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]+")


def sanitize_filename(name: str) -> str:
    base = Path(name).name
    cleaned = _SAFE_NAME.sub("_", base).strip("._") or "file"
    return cleaned[:80]


def orig_key(trip_id: str, sha256: str, file_name: str) -> str:
    """内容寻址：key 只由哈希决定（保留扩展名便于排查），
    这样「同一张照片换个文件名再传一次」仍共用同一份存储对象。"""
    suffix = Path(sanitize_filename(file_name)).suffix.lower()[:8]
    return f"trips/{trip_id}/orig/{sha256[:2]}/{sha256}/original{suffix}"


def derived_key(sha256: str, kind: str) -> str:
    return f"derived/{sha256[:2]}/{sha256}_{kind}.webp"


def temp_upload_key(upload_token: str) -> str:
    return f"uploads/{upload_token}.part"


@runtime_checkable
class ObjectStore(Protocol):
    def open(self, key: str) -> BinaryIO: ...
    def put_file(self, src: Path, key: str) -> int: ...
    def put_bytes(self, key: str, data: bytes) -> int: ...
    def exists(self, key: str) -> bool: ...
    def size(self, key: str) -> int: ...
    def delete(self, key: str) -> None: ...


class LocalObjectStore:
    def __init__(self, root: Path) -> None:
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)

    def _resolve(self, key: str) -> Path:
        if key.startswith("/") or ".." in Path(key).parts:
            raise ValueError(f"非法存储 key: {key!r}")
        path = (self.root / key).resolve()
        if not str(path).startswith(str(self.root.resolve())):
            raise ValueError(f"存储 key 越界: {key!r}")
        return path

    def open(self, key: str) -> BinaryIO:
        return open(self._resolve(key), "rb")

    def put_file(self, src: Path, key: str) -> int:
        dest = self._resolve(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest)
        return dest.stat().st_size

    def put_bytes(self, key: str, data: bytes) -> int:
        dest = self._resolve(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        return len(data)

    def exists(self, key: str) -> bool:
        return self._resolve(key).is_file()

    def size(self, key: str) -> int:
        return self._resolve(key).stat().st_size

    def delete(self, key: str) -> None:
        path = self._resolve(key)
        if path.is_file():
            path.unlink()


_store: ObjectStore | None = None


def get_store() -> ObjectStore:
    global _store
    if _store is None:
        settings = get_settings()
        if settings.storage_driver != "localfs":
            raise NotImplementedError(
                f"STORAGE_DRIVER={settings.storage_driver} 尚未实现（阶段 4 前只支持 localfs）"
            )
        _store = LocalObjectStore(settings.storage_root)
    return _store


def reset_store() -> None:
    global _store
    _store = None
