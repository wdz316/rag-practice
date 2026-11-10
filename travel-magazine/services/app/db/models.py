"""数据模型：对应 docs/02-data-model.md 的 DDL。

约定：
- 主键统一 TEXT uuid4；时间统一 TEXT ISO8601 UTC（可字典序比较）。
- 未知一律 NULL，禁止用 0 / 空串 / now() 填充。
- 不使用 Postgres 方言类型（UUID/JSONB/ARRAY），保证 SQLite 开发态可跑。
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    JSON,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def new_id() -> str:
    return str(uuid.uuid4())


def utcnow_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Base(DeclarativeBase):
    pass


class TimestampMixin:
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    created_at: Mapped[str] = mapped_column(String(32), default=utcnow_iso, nullable=False)


# ---------------------------------------------------------------- 身份


class User(Base, TimestampMixin):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    password_hash: Mapped[str] = mapped_column(String(256), nullable=False)
    display_name: Mapped[str | None] = mapped_column(String(120))
    disabled_at: Mapped[str | None] = mapped_column(String(32))


class Session(Base, TimestampMixin):
    __tablename__ = "sessions"

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[str] = mapped_column(String(32), nullable=False)
    user_agent: Mapped[str | None] = mapped_column(String(400))


# ---------------------------------------------------------------- Trip / Day / Event / Asset


class Trip(Base, TimestampMixin):
    __tablename__ = "trips"

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    title_source: Mapped[str] = mapped_column(String(16), default="user", nullable=False)
    start_date: Mapped[str | None] = mapped_column(String(10))
    end_date: Mapped[str | None] = mapped_column(String(10))
    timezone: Mapped[str | None] = mapped_column(String(64))
    timezone_source: Mapped[str | None] = mapped_column(String(24))
    status: Mapped[str] = mapped_column(String(24), default="draft", nullable=False)
    template_id: Mapped[str | None] = mapped_column(String(64))
    cluster_config: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    cluster_config_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    cover_asset_id: Mapped[str | None] = mapped_column(String(36))
    updated_at: Mapped[str] = mapped_column(String(32), default=utcnow_iso, nullable=False)
    deleted_at: Mapped[str | None] = mapped_column(String(32))


class TripDay(Base, TimestampMixin):
    __tablename__ = "trip_days"
    __table_args__ = (UniqueConstraint("trip_id", "day_index", name="uq_trip_days_trip_index"),)

    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), nullable=False, index=True)
    date: Mapped[str | None] = mapped_column(String(10))
    day_index: Mapped[int] = mapped_column(Integer, nullable=False)
    timezone: Mapped[str | None] = mapped_column(String(64))
    summary: Mapped[str | None] = mapped_column(Text)
    summary_source: Mapped[str | None] = mapped_column(String(16))


class Asset(Base, TimestampMixin):
    __tablename__ = "assets"
    __table_args__ = (
        Index("ix_assets_trip_time", "trip_id", "captured_at"),
        Index("ix_assets_trip_hash", "trip_id", "file_hash"),
        Index("ix_assets_trip_sim", "trip_id", "similarity_group_id"),
    )

    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), nullable=False)
    file_name: Mapped[str] = mapped_column(String(400), nullable=False)
    file_type: Mapped[str] = mapped_column(String(16), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False)
    mime_type: Mapped[str] = mapped_column(String(80), nullable=False)
    file_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    phash: Mapped[str | None] = mapped_column(String(16))
    phash_version: Mapped[str | None] = mapped_column(String(24))
    captured_at: Mapped[str | None] = mapped_column(String(32))
    captured_local: Mapped[str | None] = mapped_column(String(32))
    captured_tz_offset_min: Mapped[int | None] = mapped_column(Integer)
    time_source: Mapped[str] = mapped_column(String(16), default="unknown", nullable=False)
    time_confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    geo_source: Mapped[str | None] = mapped_column(String(16))
    geo_confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    duration: Mapped[float | None] = mapped_column(Float)
    camera_model: Mapped[str | None] = mapped_column(String(120))
    is_primary: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    quality_score: Mapped[float | None] = mapped_column(Float)
    quality_breakdown: Mapped[dict | None] = mapped_column(JSON)
    visual_tags: Mapped[list | None] = mapped_column(JSON)
    embedding: Mapped[bytes | None] = mapped_column()
    embedding_model: Mapped[str | None] = mapped_column(String(80))
    duplicate_group_id: Mapped[str | None] = mapped_column(String(36))
    similarity_group_id: Mapped[str | None] = mapped_column(String(36))
    processing_status: Mapped[str] = mapped_column(String(16), default="uploaded", nullable=False)
    processing_error: Mapped[str | None] = mapped_column(Text)
    deleted_at: Mapped[str | None] = mapped_column(String(32))


class Event(Base, TimestampMixin):
    __tablename__ = "events"
    __table_args__ = (Index("ix_events_trip", "trip_id", "sort_key"),)

    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), nullable=False)
    day_id: Mapped[str | None] = mapped_column(ForeignKey("trip_days.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    title_source: Mapped[str] = mapped_column(String(16), default="auto", nullable=False)
    start_time: Mapped[str | None] = mapped_column(String(32))
    end_time: Mapped[str | None] = mapped_column(String(32))
    location_name: Mapped[str | None] = mapped_column(String(200))
    location_source: Mapped[str | None] = mapped_column(String(24))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    location_confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    scene_tags: Mapped[list | None] = mapped_column(JSON)
    classification_confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    needs_review: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    sort_key: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    algorithm_version: Mapped[str] = mapped_column(String(24), default="cluster-v1", nullable=False)


class EventAsset(Base):
    __tablename__ = "event_assets"

    event_id: Mapped[str] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), primary_key=True)
    asset_id: Mapped[str] = mapped_column(
        ForeignKey("assets.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(20), primary_key=True, default="member")
    rank: Mapped[int | None] = mapped_column(Integer)
    score: Mapped[float | None] = mapped_column(Float)
    reason: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[str] = mapped_column(String(32), default=utcnow_iso, nullable=False)


# ---------------------------------------------------------------- 存储


class StorageObject(Base):
    __tablename__ = "storage_objects"

    key: Mapped[str] = mapped_column(String(512), primary_key=True)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    ref_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[str] = mapped_column(String(32), default=utcnow_iso, nullable=False)


class AssetFile(Base, TimestampMixin):
    __tablename__ = "asset_files"
    __table_args__ = (UniqueConstraint("asset_id", "kind", name="uq_asset_files_asset_kind"),)

    asset_id: Mapped[str] = mapped_column(ForeignKey("assets.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    storage_key: Mapped[str] = mapped_column(ForeignKey("storage_objects.key"), nullable=False)
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    bytes: Mapped[int | None] = mapped_column(Integer)


class AssetGroup(Base, TimestampMixin):
    __tablename__ = "asset_groups"

    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), nullable=False, index=True)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    signature: Mapped[str | None] = mapped_column(String(128))
    keeper_asset_id: Mapped[str | None] = mapped_column(String(36))
    member_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    algorithm_version: Mapped[str | None] = mapped_column(String(24))


class AssetGroupMember(Base):
    __tablename__ = "asset_group_members"

    group_id: Mapped[str] = mapped_column(ForeignKey("asset_groups.id", ondelete="CASCADE"), primary_key=True)
    asset_id: Mapped[str] = mapped_column(
        ForeignKey("assets.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    distance: Mapped[float | None] = mapped_column(Float)
    is_keeper: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


# ---------------------------------------------------------------- 上传


class UploadSession(Base, TimestampMixin):
    __tablename__ = "upload_sessions"
    __table_args__ = (UniqueConstraint("trip_id", "client_file_key", name="uq_upload_trip_client_key"),)

    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), nullable=False)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), nullable=False)
    client_file_key: Mapped[str] = mapped_column(String(64), nullable=False)
    file_name: Mapped[str] = mapped_column(String(400), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False)
    mime_type: Mapped[str] = mapped_column(String(80), nullable=False)
    chunk_size: Mapped[int] = mapped_column(Integer, nullable=False)
    total_parts: Mapped[int] = mapped_column(Integer, nullable=False)
    received_parts: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    temp_key: Mapped[str] = mapped_column(String(512), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="open", nullable=False)
    asset_id: Mapped[str | None] = mapped_column(String(36))
    expires_at: Mapped[str] = mapped_column(String(32), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(32), default=utcnow_iso, nullable=False)


# ---------------------------------------------------------------- 任务 / AI / 成本 / 待确认


class Job(Base, TimestampMixin):
    __tablename__ = "jobs"
    __table_args__ = (
        UniqueConstraint("trip_id", "type", "payload_hash", name="uq_jobs_dedupe"),
        Index("ix_jobs_pick", "status", "run_after", "priority"),
    )

    trip_id: Mapped[str | None] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"))
    type: Mapped[str] = mapped_column(String(40), nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="queued", nullable=False)
    priority: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    run_after: Mapped[str] = mapped_column(String(32), default=utcnow_iso, nullable=False)
    worker_id: Mapped[str | None] = mapped_column(String(64))
    heartbeat_at: Mapped[str | None] = mapped_column(String(32))
    started_at: Mapped[str | None] = mapped_column(String(32))
    finished_at: Mapped[str | None] = mapped_column(String(32))
    result: Mapped[dict | None] = mapped_column(JSON)
    error: Mapped[str | None] = mapped_column(Text)


class AiCall(Base, TimestampMixin):
    __tablename__ = "ai_calls"

    trip_id: Mapped[str | None] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"))
    purpose: Mapped[str] = mapped_column(String(32), nullable=False)
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    model: Mapped[str] = mapped_column(String(80), nullable=False)
    prompt_version: Mapped[str] = mapped_column(String(24), nullable=False)
    request_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    image_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    image_pixels: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    tokens_in: Mapped[int | None] = mapped_column(Integer)
    tokens_out: Mapped[int | None] = mapped_column(Integer)
    cost_usd: Mapped[float | None] = mapped_column(Float)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    response: Mapped[dict | None] = mapped_column(JSON)
    error: Mapped[str | None] = mapped_column(Text)


class CostEntry(Base, TimestampMixin):
    __tablename__ = "cost_entries"

    trip_id: Mapped[str | None] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"))
    category: Mapped[str] = mapped_column(String(24), nullable=False)
    quantity: Mapped[float] = mapped_column(Float, nullable=False)
    unit: Mapped[str] = mapped_column(String(24), nullable=False)
    unit_cost: Mapped[float] = mapped_column(Float, nullable=False)
    amount_usd: Mapped[float] = mapped_column(Float, nullable=False)
    meta: Mapped[dict | None] = mapped_column(JSON)


class ReviewFlag(Base, TimestampMixin):
    __tablename__ = "review_flags"

    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(16), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(36), nullable=False)
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), default="info", nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    resolved_at: Mapped[str | None] = mapped_column(String(32))
    resolution: Mapped[dict | None] = mapped_column(JSON)


# ---------------------------------------------------------------- 杂志 / 分享


class MagazineDocument(Base, TimestampMixin):
    __tablename__ = "magazine_documents"

    trip_id: Mapped[str] = mapped_column(ForeignKey("trips.id", ondelete="CASCADE"), nullable=False, index=True)
    template_id: Mapped[str] = mapped_column(String(64), nullable=False)
    template_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="composing", nullable=False)
    outline: Mapped[dict | None] = mapped_column(JSON)
    theme: Mapped[dict | None] = mapped_column(JSON)
    page_count: Mapped[int | None] = mapped_column(Integer)
    validation: Mapped[dict | None] = mapped_column(JSON)
    prompt_version: Mapped[str | None] = mapped_column(String(24))
    updated_at: Mapped[str] = mapped_column(String(32), default=utcnow_iso, nullable=False)


class MagazinePage(Base, TimestampMixin):
    __tablename__ = "magazine_pages"
    __table_args__ = (UniqueConstraint("document_id", "page_index", name="uq_pages_doc_index"),)

    document_id: Mapped[str] = mapped_column(
        ForeignKey("magazine_documents.id", ondelete="CASCADE"), nullable=False
    )
    page_index: Mapped[int] = mapped_column(Integer, nullable=False)
    page_type: Mapped[str] = mapped_column(String(24), nullable=False)
    template_slot: Mapped[str | None] = mapped_column(String(40))
    blocks: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    event_ids: Mapped[list | None] = mapped_column(JSON)


class RenderArtifact(Base, TimestampMixin):
    __tablename__ = "render_artifacts"

    document_id: Mapped[str] = mapped_column(
        ForeignKey("magazine_documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    storage_key: Mapped[str] = mapped_column(String(512), nullable=False)
    bytes: Mapped[int | None] = mapped_column(Integer)
    sha256: Mapped[str | None] = mapped_column(String(64))


class ShareLink(Base, TimestampMixin):
    __tablename__ = "share_links"

    document_id: Mapped[str] = mapped_column(
        ForeignKey("magazine_documents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    include_map: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    expires_at: Mapped[str | None] = mapped_column(String(32))
    revoked_at: Mapped[str | None] = mapped_column(String(32))
    view_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
