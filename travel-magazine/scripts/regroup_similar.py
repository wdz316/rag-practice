"""为已有旅行重算相似分组（历史数据补跑）。

新上传的素材在 ingest 时就会分组；这个脚本用于把规则改动应用到已有数据。

    python scripts/regroup_similar.py [--base ...]   # 直接读库，不经过 API
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services"))

from sqlalchemy import select  # noqa: E402

from app.analyze.similar import rebuild_similar_groups  # noqa: E402
from app.core.db import get_session_factory  # noqa: E402
from app.db.models import Trip  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--trip-id", default=None, help="只处理某个 trip，默认全部")
    args = parser.parse_args()

    session = get_session_factory()()
    try:
        query = select(Trip).where(Trip.deleted_at.is_(None))
        if args.trip_id:
            query = query.where(Trip.id == args.trip_id)
        trips = list(session.scalars(query))
        if not trips:
            print("没有需要处理的旅行")
            return 0
        for trip in trips:
            stats = rebuild_similar_groups(session, trip)
            session.commit()
            print(
                f"{trip.title:<24} buckets={stats['buckets']:<3} "
                f"groups={stats['groups']:<3} grouped={stats['grouped_assets']:<4} "
                f"pairs={stats['pairs']}"
            )
        return 0
    finally:
        session.close()


if __name__ == "__main__":
    sys.exit(main())
