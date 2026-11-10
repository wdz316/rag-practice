"""任务消费循环。

单写入方的另一半：worker 与 API 共用同一套 ORM 与配置，但以独立进程运行，
避免图像处理阻塞 HTTP（docs/01-architecture.md §1）。
"""

from __future__ import annotations

import logging
import os
import socket
import time

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.db import get_session_factory
from app.db.models import Job, utcnow_iso
from app.services.ingest import IngestError, ingest_asset, mark_failed

log = logging.getLogger("worker")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

WORKER_ID = f"{socket.gethostname()}-{os.getpid()}"
POLL_INTERVAL_SECONDS = 1.0
BACKOFF_BASE_SECONDS = 5


def claim_job(db: Session) -> Job | None:
    now = utcnow_iso()
    candidate = db.scalar(
        select(Job)
        .where(Job.status == "queued", Job.run_after <= now)
        .order_by(Job.priority, Job.created_at)
        .limit(1)
    )
    if candidate is None:
        return None
    # 原子抢占：并发下只有一方 rowcount=1
    claimed = db.execute(
        update(Job)
        .where(Job.id == candidate.id, Job.status == "queued")
        .values(
            status="running",
            worker_id=WORKER_ID,
            started_at=now,
            heartbeat_at=now,
            attempts=Job.attempts + 1,
        )
    ).rowcount
    if claimed != 1:
        db.rollback()
        return None
    db.commit()
    return db.get(Job, candidate.id)


def _handle_asset_ingest(db: Session, job: Job) -> dict:
    asset_id = (job.payload or {}).get("asset_id")
    if not asset_id:
        raise IngestError("任务缺少 asset_id")
    return ingest_asset(db, asset_id)


HANDLERS = {"asset.ingest": _handle_asset_ingest}


def run_once() -> bool:
    """处理一个任务；返回是否有任务被处理。测试直接调用它。"""
    factory = get_session_factory()
    db = factory()
    try:
        job = claim_job(db)
        if job is None:
            return False
        handler = HANDLERS.get(job.type)
        if handler is None:
            job.status = "failed"
            job.error = f"未知任务类型: {job.type}"
            job.finished_at = utcnow_iso()
            db.commit()
            return True
        try:
            result = handler(db, job)
            job.status = "succeeded"
            job.result = result
            job.finished_at = utcnow_iso()
            job.heartbeat_at = utcnow_iso()
            db.commit()
            log.info("任务完成 %s %s", job.type, job.payload)
        except Exception as exc:  # noqa: BLE001 — 任务级隔离，失败不拖垮循环
            db.rollback()
            job = db.get(Job, job.id)
            log.exception("任务失败 %s", job.type if job else "?")
            if job is not None:
                if job.attempts >= job.max_attempts:
                    job.status = "failed"
                    job.error = str(exc)[:2000]
                else:
                    job.status = "queued"
                    job.run_after = _after_seconds(BACKOFF_BASE_SECONDS * 2 ** (job.attempts - 1))
                    job.error = str(exc)[:2000]
                job.finished_at = utcnow_iso()
                asset_id = (job.payload or {}).get("asset_id")
                if asset_id and job.status == "failed":
                    mark_failed(db, asset_id, str(exc))
                db.commit()
        return True
    finally:
        db.close()


def _after_seconds(seconds: float) -> str:
    from datetime import datetime, timedelta, timezone

    moment = datetime.now(timezone.utc) + timedelta(seconds=seconds)
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def main() -> None:
    log.info("worker 启动: %s", WORKER_ID)
    while True:
        try:
            if not run_once():
                time.sleep(POLL_INTERVAL_SECONDS)
        except KeyboardInterrupt:
            log.info("worker 退出")
            return
        except Exception:  # noqa: BLE001
            log.exception("worker 循环异常，2 秒后重试")
            time.sleep(2)


if __name__ == "__main__":
    main()
