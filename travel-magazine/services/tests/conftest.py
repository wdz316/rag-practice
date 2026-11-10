"""测试夹具。

注意：环境变量必须在导入 app.* 之前设置（配置是模块级缓存），
因此本文件顶部先落地临时目录，再导入应用模块。
"""

from __future__ import annotations

import os
import shutil
import tempfile
from pathlib import Path

_TMP = Path(tempfile.mkdtemp(prefix="travel-magazine-test-"))
os.environ["APP_ENV"] = "dev"
os.environ["DATABASE_URL"] = f"sqlite:///{(_TMP / 'test.db').as_posix()}"
os.environ["STORAGE_ROOT"] = str(_TMP / "storage")
os.environ["SESSION_SECRET"] = "test-session-secret"
os.environ["INTERNAL_HMAC_SECRET"] = "test-internal-secret"
os.environ["AI_PROVIDER"] = "mock"
os.environ["AI_MONTHLY_BUDGET_USD"] = "0"
os.environ["MAX_UPLOAD_BYTES"] = str(20 * 1024 * 1024)
os.environ["ASSET_URL_TTL_SECONDS"] = "900"

import numpy as np  # noqa: E402
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image, ImageFilter  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.core.db import get_engine, get_session_factory, reset_engine  # noqa: E402
from app.core.storage import reset_store  # noqa: E402
from app.db.models import Base  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _database_schema():
    Base.metadata.create_all(get_engine())
    yield
    shutil.rmtree(_TMP, ignore_errors=True)


@pytest.fixture(autouse=True)
def _fresh_state():
    """每个用例都从空库 + 空存储开始，避免顺序依赖。"""
    engine = get_engine()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    shutil.rmtree(get_settings().storage_root, ignore_errors=True)
    reset_store()
    yield


@pytest.fixture()
def client() -> TestClient:
    from app.main import app

    return TestClient(app)


@pytest.fixture()
def session():
    factory = get_session_factory()
    db = factory()
    try:
        yield db
    finally:
        db.close()


# ---------------------------------------------------------------- 素材构造


def make_jpeg(
    path: Path,
    *,
    when: str | None = "2024:03:15 14:22:33",
    offset: str | None = "+09:00",
    lat: float | None = 35.0116,
    lon: float | None = 135.7681,
    seed: int = 1,
    blur: bool = False,
    flat: bool = False,
    variant: float = 0.0,
    size: tuple[int, int] = (900, 1200),
) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    if flat:
        image = Image.new("RGB", size, (250, 250, 250))
    else:
        rng = np.random.default_rng(seed)
        base = rng.random((30, 24, 3))
        low = np.kron(base, np.ones((size[1] // 30, size[0] // 24, 1)))
        # variant 制造「相似但不相同」：同一底图整体偏移几个灰阶
        array = np.clip(low * 255 + rng.random(low.shape) * 20 + variant, 0, 255).astype("uint8")
        # 显式 resize 到目标尺寸，避免整除误差导致测试期望与实际不符
        image = Image.fromarray(array).resize(size, Image.Resampling.LANCZOS)
        if blur:
            image = image.filter(ImageFilter.GaussianBlur(radius=14))

    exif: Image.Exif | None = None
    if when is not None or lat is not None:
        exif = Image.Exif()
        exif[0x0110] = "TestCam 9000"
        if when is not None:
            exif[36867] = when
            if offset:
                exif[36881] = offset
        if lat is not None and lon is not None:
            gps = exif.get_ifd(0x8825)
            gps[1] = "N" if lat >= 0 else "S"
            gps[2] = (abs(lat), 0.0, 0.0)
            gps[3] = "E" if lon >= 0 else "W"
            gps[4] = (abs(lon), 0.0, 0.0)

    if exif is None:
        image.save(path, format="JPEG", quality=90)
    else:
        image.save(path, format="JPEG", quality=90, exif=exif)
    return path


@pytest.fixture()
def jpeg_factory(tmp_path: Path):
    def _factory(name: str = "IMG_20240315_142233.jpg", **kwargs) -> Path:
        return make_jpeg(tmp_path / name, **kwargs)

    return _factory


# ---------------------------------------------------------------- 常用动作


def register(client: TestClient, email: str = "a@example.com", password: str = "password123") -> dict:
    response = client.post("/api/auth/register", json={"email": email, "password": password})
    assert response.status_code == 201, response.text
    return response.json()


def create_trip(client: TestClient, title: str = "京都三日", timezone: str | None = "Asia/Tokyo") -> dict:
    response = client.post("/api/trips", json={"title": title, "timezone": timezone})
    assert response.status_code == 201, response.text
    return response.json()


def upload(client: TestClient, trip_id: str, path: Path, name: str | None = None) -> dict:
    with open(path, "rb") as fp:
        response = client.post(
            f"/api/trips/{trip_id}/assets",
            files={"file": (name or path.name, fp, "image/jpeg")},
        )
    return {"status": response.status_code, "body": response.json() if response.content else None}


def drain_worker(limit: int = 50) -> int:
    from app.worker import run_once

    processed = 0
    while processed < limit and run_once():
        processed += 1
    return processed


def fresh(session) -> None:
    """结束当前只读事务，确保读到 API/worker 已提交的最新数据。"""
    session.rollback()
