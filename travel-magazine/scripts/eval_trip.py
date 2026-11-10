"""真实素材评测（PRD §13 那张表的一行）。

用法：
    python scripts/eval_trip.py --trip trip-01-kyoto [--base http://localhost:8000] [--limit 0]

前置：API 与 worker 已启动，eval/manifest.json 已登记该素材目录。
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
MEDIA_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".mp4", ".mov"}


def load_trip(manifest_path: Path, trip_id: str) -> dict:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for trip in manifest.get("trips", []):
        if trip.get("id") == trip_id:
            return trip
    raise SystemExit(f"manifest 里没有 trip_id={trip_id}")


def collect(source_dir: Path) -> list[Path]:
    return sorted(
        path
        for path in source_dir.rglob("*")
        if path.is_file() and path.suffix.lower() in MEDIA_SUFFIXES
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--trip", required=True)
    parser.add_argument("--manifest", default="eval/manifest.json")
    parser.add_argument("--base", default="http://localhost:8000")
    parser.add_argument("--limit", type=int, default=0, help="只取前 N 个文件（0 = 全部）")
    parser.add_argument("--timeout", type=float, default=3600.0)
    args = parser.parse_args()

    trip = load_trip(ROOT / args.manifest, args.trip)
    source_dir = Path(trip["source_dir"])
    if not source_dir.is_dir():
        raise SystemExit(f"素材目录不存在: {source_dir}")

    files = collect(source_dir)
    if args.limit:
        files = files[: args.limit]
    if not files:
        raise SystemExit("素材目录里没有受支持的文件")

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    results_dir = ROOT / "eval" / "runs"
    results_dir.mkdir(parents=True, exist_ok=True)
    out_path = results_dir / f"{args.trip}-{stamp}.json"

    with httpx.Client(base_url=args.base, timeout=120.0) as client:
        email = f"eval-{stamp.lower()}@example.com"
        client.post("/api/auth/register", json={"email": email, "password": "eval-password-123"})
        created = client.post(
            "/api/trips",
            json={"title": trip.get("id", "eval"), "timezone": trip.get("timezone")},
        )
        if created.status_code != 201:
            raise SystemExit(f"创建旅行失败: {created.status_code} {created.text[:200]}")
        trip_id = created.json()["id"]

        started = time.time()
        failures: list[dict] = []
        for index, path in enumerate(files, start=1):
            with open(path, "rb") as fp:
                response = client.post(
                    f"/api/trips/{trip_id}/assets",
                    files={"file": (path.name, fp, "application/octet-stream")},
                )
            if response.status_code != 201:
                failures.append({"file": str(path), "status": response.status_code})
            if index % 50 == 0:
                print(f"  已上传 {index}/{len(files)}")
        upload_seconds = time.time() - started

        deadline = time.time() + args.timeout
        summary: dict = {}
        while time.time() < deadline:
            payload = client.get(f"/api/trips/{trip_id}/assets").json()
            summary = payload["summary"]
            if summary["processing"] == 0:
                break
            time.sleep(2.0)
        total_seconds = time.time() - started

        payload = client.get(f"/api/trips/{trip_id}/assets").json()
        summary = payload["summary"]
        assets = payload["items"]
        identified = [asset for asset in assets if asset["captured_local"]]
        with_gps = [asset for asset in assets if asset["has_gps"]]
        scored = [asset["quality_score"] for asset in assets if asset["quality_score"] is not None]

    ground_truth = trip.get("ground_truth", {})
    report = {
        "trip": args.trip,
        "category": trip.get("category"),
        "trip_id": trip_id,
        "files_uploaded": len(files),
        "upload_failures": failures,
        "summary": summary,
        "metrics": {
            "assets": summary["assets"],
            "duplicate_groups": summary["duplicate_groups"],
            "no_time": summary["no_time"],
            "no_gps": summary["no_gps"],
            "days": summary["days"],
            "time_identified_ratio": round(len(identified) / len(assets), 3) if assets else 0,
            "gps_ratio": round(len(with_gps) / len(assets), 3) if assets else 0,
            "mean_quality": round(sum(scored) / len(scored), 3) if scored else None,
            "upload_seconds": round(upload_seconds, 1),
            "total_seconds": round(total_seconds, 1),
            "ground_truth": ground_truth,
        },
        "manual": {
            "event_count_accuracy": None,
            "representative_photo_review": None,
            "story_quality_review": None,
            "note": "这三项按 PRD §13 必须人工盲评，不由脚本填",
        },
    }
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    print("")
    print(f"{'素材':>6} {'天数':>4} {'重复组':>6} {'无时间':>7} {'无GPS':>6} {'时间识别':>8} {'耗时':>8}")
    print(
        f"{report['metrics']['assets']:>6} {summary['days']:>4} {summary['duplicate_groups']:>6}"
        f" {summary['no_time']:>7} {summary['no_gps']:>6}"
        f" {report['metrics']['time_identified_ratio']:>8.1%} {total_seconds:>7.0f}s"
    )
    print(f"\n报告已写入 {out_path.relative_to(ROOT)}")
    if failures:
        print(f"注意：{len(failures)} 个文件上传失败，详见报告")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
