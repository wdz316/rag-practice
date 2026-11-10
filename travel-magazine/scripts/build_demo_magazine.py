"""用真实素材 + 示例文案排出一版本地杂志（演示用）。

    python scripts/build_demo_magazine.py --trip-title real-2020-12 --copy eval/copy/2020-12.json

做了什么：
1. 跑事件聚类（稀疏素材走 period 成段）
2. 用给定文案 compose 页面
3. 打印杂志 URL（浏览器打开 /magazine/<id>）

注意：这里不经过 HTTP，直接读库；正式链路是 POST /api/trips/{id}/generate。
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "services"))

from sqlalchemy import select  # noqa: E402

from app.cluster.segment import cluster_trip  # noqa: E402
from app.compose.magazine import compose_magazine  # noqa: E402
from app.core.db import get_session_factory  # noqa: E402
from app.db.models import Event, Trip  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--trip-title", required=True)
    parser.add_argument("--copy", default=None)
    parser.add_argument("--template", default="editorial-serif")
    args = parser.parse_args()

    session = get_session_factory()()
    try:
        trip = session.scalar(select(Trip).where(Trip.title == args.trip_title))
        if trip is None:
            print(f"找不到旅行: {args.trip_title}")
            return 1

        stats = cluster_trip(session, trip)
        session.commit()
        print(f"聚类: {stats}")

        copy = json.loads(Path(args.copy).read_text(encoding="utf-8")) if args.copy else None
        if copy:
            # 文案的键是稳定引用 d{天序号}e{当天顺序}，必须都能落到真实事件上
            from collections import defaultdict

            from app.db.models import TripDay

            days = {d.id: d for d in session.scalars(select(TripDay).where(TripDay.trip_id == trip.id))}
            counters: dict[int, int] = defaultdict(int)
            known: set[str] = set()
            for event in session.scalars(
                select(Event).where(Event.trip_id == trip.id).order_by(Event.sort_key)
            ):
                index = days[event.day_id].day_index if event.day_id in days else 0
                counters[index] += 1
                known.add(f"d{index}e{counters[index]}")
            unknown = set((copy.get("events") or {}).keys()) - known
            if unknown:
                print(f"文案引用了不存在的事件引用: {sorted(unknown)}")
                print(f"可用引用: {sorted(known)}")
                return 1

        document = compose_magazine(session, trip, copy=copy, template_id=args.template)
        session.commit()
        print(f"document_id={document.id} pages={document.page_count}")
        print(f"打开: http://localhost:3000/magazine/{document.id}")
        return 0
    finally:
        session.close()


if __name__ == "__main__":
    sys.exit(main())
