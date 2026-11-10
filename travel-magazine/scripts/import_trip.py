"""一条命令把「一个文件夹的照片」变成一本杂志（离线批处理，不需要起服务）。

周末拍回来的素材直接跑：

    python scripts/import_trip.py --dir "D:/trips/周末" --title "周末出去溜达" --timezone Asia/Shanghai

流程：建账号（或复用）→ 建旅行 → 逐张入库（哈希/EXIF/缩略图/画质）→ 相似分组 → 事件聚类
      → 排版 → 打印 document id（要看 PDF 再加 --pdf）

不经过 HTTP，直接读写数据库与对象存储；正式链路是 web 上传 + worker。
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services"))

from sqlalchemy import select  # noqa: E402

from app.analyze.similar import rebuild_similar_groups  # noqa: E402
from app.cluster.segment import cluster_trip  # noqa: E402
from app.compose.magazine import compose_magazine  # noqa: E402
from app.core.db import get_session_factory  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.db.models import Trip, User  # noqa: E402
from app.services.ingest import ingest_asset  # noqa: E402
from app.services.trips import create_trip  # noqa: E402
from app.services.uploads import store_upload  # noqa: E402

MEDIA = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".mp4", ".mov"}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", required=True)
    parser.add_argument("--title", required=True)
    parser.add_argument("--timezone", default=None)
    parser.add_argument("--email", default="batch@travelstory.dev")
    parser.add_argument("--password", default="batch-password-123")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--pdf", action="store_true")
    args = parser.parse_args()

    source = Path(args.dir)
    if not source.is_dir():
        print(f"目录不存在: {source}")
        return 1
    files = sorted(p for p in source.rglob("*") if p.is_file() and p.suffix.lower() in MEDIA)
    if args.limit:
        files = files[: args.limit]
    if not files:
        print("没有可导入的照片/视频")
        return 1

    session = get_session_factory()()
    user = session.scalar(select(User).where(User.email == args.email))
    if user is None:
        user = User(
            email=args.email,
            password_hash=hash_password(args.password),
            display_name=args.email.split("@")[0],
        )
        session.add(user)
        session.flush()

    trip = create_trip(session, user.id, args.title, args.timezone)
    session.commit()
    print(f"trip={trip.id}  素材 {len(files)} 个  时区={args.timezone or '未设置'}")

    started = time.time()
    failed: list[str] = []
    from dataclasses import replace

    from app.core.config import get_settings

    max_bytes = replace(get_settings()).max_upload_bytes
    for index, path in enumerate(files, start=1):
        try:
            asset = store_upload(session, trip, path, path.name, max_bytes)
            session.commit()
            result = ingest_asset(session, asset.id)
            session.commit()
            if result.get("status") == "failed":
                failed.append(path.name)
        except Exception as exc:  # noqa: BLE001 —— 单张失败不影响整批
            session.rollback()
            failed.append(f"{path.name}: {exc}")
        if index % 20 == 0 or index == len(files):
            print(f"  已入库 {index}/{len(files)}  ({time.time() - started:.0f}s)")

    stats_similar = rebuild_similar_groups(session, trip)
    session.commit()
    print(f"相似分组: {stats_similar}")

    stats = cluster_trip(session, trip)
    session.commit()
    print(f"聚类: {stats}")

    document = compose_magazine(session, trip)
    session.commit()
    print(f"杂志: {document.id}  {document.page_count} 页")
    print(f"  网页: http://localhost:3000/magazine/{document.id}")

    if failed:
        print(f"失败 {len(failed)} 个:")
        for item in failed[:10]:
            print("  -", item)

    if args.pdf:
        session.close()
        import subprocess

        subprocess.run(
            [
                sys.executable,
                str(ROOT / "scripts" / "render_pdf.py"),
                "--doc",
                document.id,
                "--email",
                args.email,
                "--password",
                args.password,
            ],
            check=False,
        )
    else:
        session.close()

    print(f"总耗时 {time.time() - started:.0f}s")
    return 0 if not failed else 1


if __name__ == "__main__":
    sys.exit(main())
