"""端到端冒烟：真实 HTTP 走一遍「注册 → 建 trip → 上传 → worker → 读回缩略图」。

用真实进程（uvicorn + worker）验证，不依赖 FastAPI TestClient。
用法：
    python scripts/smoke_e2e.py [--base http://localhost:8000] [--fixture eval/fixtures/kyoto3d] [--limit 12]
"""

from __future__ import annotations

import argparse
import json
import random
import sys
import time
from pathlib import Path

import httpx


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://localhost:8000")
    parser.add_argument("--fixture", default="eval/fixtures/kyoto3d")
    parser.add_argument("--limit", type=int, default=12)
    parser.add_argument("--timeout", type=float, default=120.0)
    args = parser.parse_args()

    fixture = Path(args.fixture)
    if not (fixture / "manifest.json").is_file():
        print(f"[smoke] 缺少 fixture: {fixture}（先运行 scripts/make_fixture_trips.py）")
        return 2

    files = sorted(path for path in fixture.rglob("*") if path.is_file() and path.name != "manifest.json")
    if args.limit:
        files = files[: args.limit]

    email = f"smoke-{random.randint(100000, 999999)}@example.com"
    password = "smoke-password-123"

    with httpx.Client(base_url=args.base, timeout=60.0) as client:
        health = client.get("/api/health")
        print(f"[smoke] health {health.status_code} {health.json()}")

        response = client.post("/api/auth/register", json={"email": email, "password": password})
        if response.status_code != 201:
            print(f"[smoke] 注册失败: {response.status_code} {response.text}")
            return 1

        response = client.post("/api/trips", json={"title": "京都三日", "timezone": "Asia/Tokyo"})
        if response.status_code != 201:
            print(f"[smoke] 创建旅行失败: {response.status_code} {response.text}")
            return 1
        trip_id = response.json()["id"]
        print(f"[smoke] trip {trip_id}")

        started = time.time()
        for path in files:
            with open(path, "rb") as fp:
                upload = client.post(
                    f"/api/trips/{trip_id}/assets",
                    files={"file": (path.name, fp, "application/octet-stream")},
                )
            if upload.status_code != 201:
                print(f"[smoke] 上传失败 {path.name}: {upload.status_code} {upload.text[:200]}")
                return 1
        print(f"[smoke] 上传 {len(files)} 个文件，用时 {time.time() - started:.1f}s")

        deadline = time.time() + args.timeout
        summary: dict = {}
        while time.time() < deadline:
            payload = client.get(f"/api/trips/{trip_id}/assets").json()
            summary = payload["summary"]
            if summary["processing"] == 0:
                break
            time.sleep(1.5)

        payload = client.get(f"/api/trips/{trip_id}/assets").json()
        summary = payload["summary"]
        items = payload["items"]
        print("[smoke] summary", json.dumps(summary, ensure_ascii=False))

        failures: list[str] = []
        if summary["processing"] != 0:
            failures.append(f"仍有 {summary['processing']} 个素材未处理完")
        if summary["assets"] != len(files):
            failures.append(f"素材数 {summary['assets']} != 上传数 {len(files)}")
        if summary["failed"]:
            failures.append(f"{summary['failed']} 个素材处理失败")
        if summary["days"] < 1:
            failures.append("未识别出任何日期")

        thumbs = [item for item in items if item["thumb_url"]]
        if not thumbs:
            failures.append("没有任何缩略图")
        else:
            image = client.get(thumbs[0]["thumb_url"])
            if image.status_code != 200 or not image.content:
                failures.append(f"缩略图下载失败: {image.status_code}")
            else:
                print(
                    f"[smoke] thumb {len(image.content)} bytes, {image.headers.get('content-type')}"
                )
            # 原图不得对外提供
            if client.get(thumbs[0]["thumb_url"].replace("thumb_1024", "original")).status_code != 403:
                failures.append("原图链接未被拒绝")

        if failures:
            print("[smoke] FAIL:")
            for item in failures:
                print("  -", item)
            return 1

        print("[smoke] OK")
        return 0


if __name__ == "__main__":
    sys.exit(main())
