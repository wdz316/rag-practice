# 02 数据模型

对应 PRD §3（四层素材体系）+ §10（隐私）+ §6.4（事实分级）。

设计目标：
1. Trip → Day → Event → Asset 是骨架，未来 B（视频）/C（地图）直接复用。
2. **未知就是 NULL**，不用 0 / 空串 / 默认日期假装有值。
3. 原文件不可变、不可被流水线删除、重复内容共用一份存储对象。
4. 每一条文字都带「事实等级 + 证据」，AI 推断无法伪装成事实。
5. SQLite 可跑、Postgres 免改（不使用 JSONB / UUID / ARRAY 等方言类型）。

---

## 1. 实体关系

```
users ─┬─ sessions
       └─ trips ─┬─ trip_days ── events ── event_assets ──┐
                 │                                         │
                 ├─ assets ── asset_files ── storage_objects
                 │    └─ asset_group_members ── asset_groups (exact | similar)
                 ├─ upload_sessions
                 ├─ jobs ── ai_calls ── cost_entries
                 ├─ review_flags
                 └─ magazine_documents ─┬─ magazine_pages
                                        ├─ render_artifacts
                                        └─ share_links
```

---

## 2. DDL

### 2.1 身份与隔离

```sql
CREATE TABLE users (
  id            TEXT PRIMARY KEY,              -- uuid4
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,                 -- argon2id
  display_name  TEXT,
  created_at    TEXT NOT NULL,
  disabled_at   TEXT
);

CREATE TABLE sessions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,             -- sha256(cookie token)
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  user_agent TEXT
);
CREATE INDEX ix_sessions_user ON sessions(user_id);
```

### 2.2 Trip

```sql
CREATE TABLE trips (
  id                     TEXT PRIMARY KEY,
  user_id                TEXT NOT NULL REFERENCES users(id),
  title                  TEXT NOT NULL,
  title_source           TEXT NOT NULL DEFAULT 'user',   -- user | ai_suggested | auto
  start_date             TEXT,                            -- YYYY-MM-DD（当地日）
  end_date               TEXT,
  timezone               TEXT,                            -- IANA；NULL = 未知
  timezone_source        TEXT,                            -- exif_offset|geo_lookup|user|unknown
  status                 TEXT NOT NULL,                   -- draft|uploading|processing|ready|generating|completed|failed
  template_id            TEXT,
  cluster_config         TEXT NOT NULL,                   -- 本次聚类所用阈值 JSON 快照
  cluster_config_version INTEGER NOT NULL DEFAULT 1,
  cover_asset_id         TEXT,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  deleted_at             TEXT
);
CREATE INDEX ix_trips_user ON trips(user_id, created_at DESC);
```

> `cluster_config` 存快照而非只存版本号：阈值日后调整，历史作品必须可复现（PRD §5.3 要求阈值可配置、可迭代）。

### 2.3 Day

```sql
CREATE TABLE trip_days (
  id           TEXT PRIMARY KEY,
  trip_id      TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  date         TEXT,                              -- NULL => 「待确认组」（无可靠拍摄时间）
  day_index    INTEGER NOT NULL,
  timezone     TEXT,
  summary      TEXT,
  summary_source TEXT,                            -- ai | user
  UNIQUE (trip_id, day_index)
);
```

> 没有可靠时间的素材不会消失，它们挂在 `date IS NULL` 的那一天，`review_flags` 里列出（PRD §3.2、§13.4）。

### 2.4 Asset

```sql
CREATE TABLE assets (
  id               TEXT PRIMARY KEY,
  trip_id          TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  file_name        TEXT NOT NULL,                 -- 原始文件名，只用于展示与追溯
  file_type        TEXT NOT NULL,                 -- image | video
  file_size        INTEGER NOT NULL,
  mime_type        TEXT NOT NULL,
  file_hash        TEXT NOT NULL,                 -- SHA-256 hex（完全重复判据）
  phash            TEXT,                          -- 64bit 感知哈希，16 hex
  phash_version    TEXT,                          -- phash64-v1
  captured_at      TEXT,                          -- UTC ISO8601
  captured_local   TEXT,                          -- 当地墙上时间
  captured_tz_offset_min INTEGER,                 -- 分钟；NULL = 无偏移信息
  time_source      TEXT NOT NULL,                 -- exif|video_meta|filename|mtime|unknown
  time_confidence  REAL NOT NULL DEFAULT 0,
  latitude         REAL,
  longitude        REAL,
  geo_source       TEXT,                          -- exif|video_meta|unknown
  geo_confidence   REAL NOT NULL DEFAULT 0,
  width            INTEGER,
  height           INTEGER,
  duration         REAL,                          -- 视频时长（秒）
  camera_model     TEXT,
  is_primary       INTEGER NOT NULL DEFAULT 1,     -- 完全重复组内唯一被分析的那一份
  quality_score    REAL,                          -- 0..1
  quality_breakdown TEXT,                         -- JSON：{resolution,sharpness,exposure}
  visual_tags      TEXT,                          -- JSON array（v1 可由场景分类器/LLM 写）
  embedding        BLOB,                          -- 第二阶段（CLIP）
  embedding_model  TEXT,
  duplicate_group_id  TEXT,                       -- asset_groups(kind='exact')
  similarity_group_id TEXT,                       -- asset_groups(kind='similar')
  processing_status TEXT NOT NULL,                -- uploaded|ingesting|ingested|analyzing|analyzed|failed
  processing_error  TEXT,
  created_at       TEXT NOT NULL,
  deleted_at       TEXT
);
CREATE INDEX ix_assets_trip_time ON assets(trip_id, captured_at);
CREATE INDEX ix_assets_trip_hash ON assets(trip_id, file_hash);
CREATE INDEX ix_assets_trip_sim  ON assets(trip_id, similarity_group_id);
```

要点：
- 每次上传的**每个文件都是一行**（符合 PRD 字段表），但内容完全相同的多行共享同一个 `storage_objects` 对象，不重复占存储、不重复分析（`is_primary=0` 的行直接复制 keeper 的 phash/quality）。
- `deleted_at` 是软删；硬删只发生在「删除整个 trip」时，见 §4。

### 2.5 Event（多对多引用，不复制素材）

```sql
CREATE TABLE events (
  id                     TEXT PRIMARY KEY,
  trip_id                TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  day_id                 TEXT REFERENCES trip_days(id) ON DELETE SET NULL,
  title                  TEXT NOT NULL,
  title_source           TEXT NOT NULL DEFAULT 'auto',  -- auto | ai | user
  start_time             TEXT,
  end_time               TEXT,
  location_name          TEXT,
  location_source        TEXT,     -- gps_reverse|user|ai_inference|unknown
  latitude               REAL,
  longitude              REAL,
  location_confidence    REAL NOT NULL DEFAULT 0,
  scene_tags             TEXT,     -- JSON array
  classification_confidence REAL NOT NULL DEFAULT 0,
  needs_review           INTEGER NOT NULL DEFAULT 0,
  sort_key               INTEGER NOT NULL DEFAULT 0,
  algorithm_version      TEXT NOT NULL,   -- cluster-v1
  created_at             TEXT NOT NULL
);
CREATE INDEX ix_events_trip ON events(trip_id, sort_key);

CREATE TABLE event_assets (
  event_id   TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  asset_id   TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  role       TEXT NOT NULL,        -- member | candidate | representative | cover
  rank       INTEGER,
  score      REAL,
  reason     TEXT,                 -- JSON：打分各分量，便于调参
  created_at TEXT NOT NULL,
  PRIMARY KEY (event_id, asset_id, role)
);
CREATE INDEX ix_event_assets_asset ON event_assets(asset_id);
```

> `asset.event_ids` 在 API 层由 `event_assets` 反查得到，不落冗余列——一份素材可以同时属于两个事件（PRD §3.3 末段）。

### 2.6 存储与派生文件

```sql
CREATE TABLE storage_objects (
  key        TEXT PRIMARY KEY,      -- trips/{trip}/orig/{sha[:2]}/{sha}/original{ext}
  size       INTEGER NOT NULL,
  sha256     TEXT NOT NULL,
  ref_count  INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE asset_files (
  id         TEXT PRIMARY KEY,
  asset_id   TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,         -- original|thumb_320|thumb_1024|thumb_2048|poster
  storage_key TEXT NOT NULL REFERENCES storage_objects(key),
  width      INTEGER,
  height     INTEGER,
  bytes      INTEGER,
  created_at TEXT NOT NULL,
  UNIQUE (asset_id, kind)
);
```

原文件与缩略图 key 前缀分离（`/orig/` 与 `/derived/`），便于 CDN/权限策略差异化，也便于门禁静态断言「AI 只能读 derived」（见 07 文档）。

> **实现修正（阶段 0）**：原文件 key **只由内容哈希决定**（保留扩展名），不含原始文件名。否则「同一张照片改个名字再传一次」会落到两个对象上，去重就白做了。原始文件名保留在 `assets.file_name`，不影响追溯。

### 2.7 重复 / 相似组

```sql
CREATE TABLE asset_groups (
  id           TEXT PRIMARY KEY,
  trip_id      TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,        -- exact | similar
  signature    TEXT,                 -- exact: sha256；similar: 组内代表 phash
  keeper_asset_id TEXT,              -- 组内代表（绝不删除其他成员）
  member_count INTEGER NOT NULL,
  algorithm_version TEXT,
  created_at   TEXT NOT NULL
);

CREATE TABLE asset_group_members (
  group_id  TEXT NOT NULL REFERENCES asset_groups(id) ON DELETE CASCADE,
  asset_id  TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  distance  REAL,                    -- 与 keeper 的 Hamming 距离
  is_keeper INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (group_id, asset_id)
);
```

> 相似 ≠ 无价值，也 ≠ 可删除（PRD §4.4）。`asset_groups` 只影响「选图去重」和「AI 输入去冗余」。

### 2.8 分片上传

```sql
CREATE TABLE upload_sessions (
  id              TEXT PRIMARY KEY,
  trip_id         TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id         TEXT NOT NULL,
  client_file_key TEXT NOT NULL,     -- sha1(name|size|lastModified)：断点续传的匹配键
  file_name       TEXT NOT NULL,
  file_size       INTEGER NOT NULL,
  mime_type       TEXT NOT NULL,
  chunk_size      INTEGER NOT NULL,
  total_parts     INTEGER NOT NULL,
  received_parts  TEXT NOT NULL,     -- JSON int array
  temp_key        TEXT NOT NULL,     -- uploads/{session}/part 合并中转
  status          TEXT NOT NULL,     -- open|completing|completed|aborted|expired
  asset_id        TEXT,
  expires_at      TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE (trip_id, client_file_key)
);
```

### 2.9 任务、AI 调用、成本

```sql
CREATE TABLE jobs (
  id          TEXT PRIMARY KEY,
  trip_id     TEXT REFERENCES trips(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,        -- asset.ingest|trip.analyze|trip.cluster|trip.ai_outline|trip.ai_chapters|trip.compose|trip.render_pdf
  payload     TEXT NOT NULL,        -- JSON
  payload_hash TEXT NOT NULL,
  status      TEXT NOT NULL,        -- queued|running|succeeded|failed|canceled
  priority    INTEGER NOT NULL DEFAULT 100,
  attempts    INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_after   TEXT NOT NULL,
  worker_id   TEXT,
  heartbeat_at TEXT,
  started_at  TEXT,
  finished_at TEXT,
  result      TEXT,
  error       TEXT,
  created_at  TEXT NOT NULL,
  UNIQUE (trip_id, type, payload_hash)
);
CREATE INDEX ix_jobs_pick ON jobs(status, run_after, priority);

CREATE TABLE ai_calls (
  id            TEXT PRIMARY KEY,
  trip_id       TEXT REFERENCES trips(id) ON DELETE CASCADE,
  purpose       TEXT NOT NULL,      -- outline|chapter|caption|rerank
  provider      TEXT NOT NULL,
  model         TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  request_hash  TEXT NOT NULL,
  image_count   INTEGER NOT NULL DEFAULT 0,
  image_pixels  INTEGER NOT NULL DEFAULT 0,
  tokens_in     INTEGER,
  tokens_out    INTEGER,
  cost_usd      REAL,
  latency_ms    INTEGER,
  status        TEXT NOT NULL,      -- ok|error|budget_blocked
  response      TEXT,               -- 原始 JSON（便于复盘）
  error         TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE cost_entries (
  id         TEXT PRIMARY KEY,
  trip_id    TEXT REFERENCES trips(id) ON DELETE CASCADE,
  category   TEXT NOT NULL,         -- storage|egress|thumbnail|embedding|llm_image|llm_text|pdf
  quantity   REAL NOT NULL,
  unit       TEXT NOT NULL,         -- gb_month|gb|image|mpixel|ktoken|page
  unit_cost  REAL NOT NULL,
  amount_usd REAL NOT NULL,
  meta       TEXT,
  created_at TEXT NOT NULL
);
```

### 2.10 待确认事项

```sql
CREATE TABLE review_flags (
  id          TEXT PRIMARY KEY,
  trip_id     TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,        -- trip|day|event|asset
  entity_id   TEXT NOT NULL,
  kind        TEXT NOT NULL,        -- missing_time|missing_gps|time_conflict|geo_conflict|low_confidence_event|orphan_asset
  severity    TEXT NOT NULL,        -- info|warn|blocking
  message     TEXT NOT NULL,
  resolved_at TEXT,
  resolution  TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX ix_flags_trip ON review_flags(trip_id, resolved_at);
```

> PRD §2.2「不要逐张检查」。`blocking` 只能来自「整体日期冲突」这类必须二选一的场景；其余都是 `info/warn`，用户可一键「全部忽略并继续」。

### 2.11 杂志

```sql
CREATE TABLE magazine_documents (
  id            TEXT PRIMARY KEY,
  trip_id       TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  template_id   TEXT NOT NULL,
  template_version INTEGER NOT NULL,
  status        TEXT NOT NULL,      -- composing|composed|rendering|ready|failed
  outline       TEXT,               -- LLM#1 结构化输出（含 fact_level）
  theme         TEXT,               -- JSON：字体/配色 token
  page_count    INTEGER,
  validation    TEXT,               -- JSON：事实校验违规清单
  prompt_version TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE magazine_pages (
  id          TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES magazine_documents(id) ON DELETE CASCADE,
  page_index  INTEGER NOT NULL,
  page_type   TEXT NOT NULL,        -- cover|overview|map|day_opening|event_spread|closing
  template_slot TEXT,
  blocks      TEXT NOT NULL,        -- JSON Block[]（见 06 文档）
  event_ids   TEXT,                 -- JSON
  UNIQUE (document_id, page_index)
);

CREATE TABLE render_artifacts (
  id          TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES magazine_documents(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,        -- html|pdf|cover_thumb
  storage_key TEXT NOT NULL,
  bytes       INTEGER,
  sha256      TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE share_links (
  id           TEXT PRIMARY KEY,
  document_id  TEXT NOT NULL REFERENCES magazine_documents(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  include_map  INTEGER NOT NULL DEFAULT 0,   -- 默认不展示地图/坐标
  expires_at   TEXT,
  revoked_at   TEXT,
  view_count   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL
);
```

---

## 3. 语义约定（写代码前必须统一）

### 3.1 时间

| 字段 | 含义 |
|---|---|
| `captured_at` | **UTC** ISO8601。缺失 = NULL，永不填 0 或 now() |
| `captured_local` | 当地墙上时间（给用户看、给 Day 分组） |
| `captured_tz_offset_min` | 来自 EXIF `OffsetTimeOriginal` / 视频元数据；没有就是 NULL |
| `time_source` | 取值链：exif > video_meta > filename > mtime > unknown |
| `time_confidence` | exif=1.0；filename=0.8；mtime=0.2；unknown=0 |

> **实现修正（阶段 0）**：`mtime` 只记录来源，**不写 `captured_at`**。文件修改时间会被拷贝、U 盘、云同步改写，拿它当拍摄时间就等于编造。这类素材 `captured_at IS NULL`，进待确认组。

- 有 local 但无 offset 时：用 `trip.timezone` 推断，并把 `time_confidence` 乘 0.9；连 trip 时区都没有时按「当地墙上时间≈UTC」排序，`tz_offset_min` 保持 NULL，置信度 0.6（不声明偏移）。
- 跨时区旅行会让 local 时间出现「倒流」。检测到 `captured_local` 相对前一张倒退 > 2h 时，写 `time_conflict` flag，但不修改原值。
- `time_source='mtime'` 的素材 `captured_at` 为 NULL，进「待确认组」，不参与事件切分的主时间轴（避免 U 盘拷贝污染）。

### 3.2 Day 归属

`local_date = 按 (captured_at + offset) 换算到 trip.timezone 的日历日`。
`trip_days` 的日期序列以素材实际覆盖范围为准，**不按 start_date→end_date 补齐空白天**（没素材就没有那天）。

### 3.3 事实等级

所有对外文字（事件标题/描述/章节导语/图注）统一结构：

```json
{ "text": "清晨从酒店步行前往清水寺", "fact_level": "inference", "evidence": ["event:e_102", "asset:a_33"] }
```

`fact_level` 三档，对应 PRD §6.4：

| 值 | 允许的原话 |
|---|---|
| `fact` | 只能来自 EXIF/GPS/文件本身（时间、坐标、像素、时长、文件数） |
| `vision` | 「画面中有红色鸟居」——可被照片直接验证 |
| `inference` | 「可能是一次徒步」——必须用留白措辞（可能/似乎/大致），且不得包含人名、餐饮体验、情绪、人物关系 |

`location_name` 同理：`location_source='ai_inference'` 的地点名不得出现在 `fact_level='fact'` 的句子里。

---

## 4. 红线（必须由代码与门禁同时保证）

| # | 约束 | 落地方式 |
|---|---|---|
| R1 | 原始文件字节不可变 | `asset_files(kind='original')` 写入后无更新路径；ingest 结束时重算 sha256 与 `storage_objects.sha256` 比对，不一致即 `failed` |
| R2 | 流水线永删原文件 | 全库仅 `TripDeletionService` 可调用 `ObjectStore.delete`；`storage_objects.ref_count>0` 时拒绝删除 |
| R3 | 重复/相似不删除任何素材 | `asset_groups` 只有写入，无删除；选图只过滤「同一相似组最多 1 张」 |
| R4 | 事件引用而非复制素材 | 只允许 `event_assets` 建立关系，禁止复制 storage key |
| R5 | 发给模型的不含原始文件与坐标 | AI 适配层只接受 `thumb_1024|poster` 的存储键，且 payload 构造器显式丢弃 lat/lon（只留城市级 location_name） |
| R6 | 未知保持未知 | 禁止 `COALESCE(captured_at, now())` 一类写法；测试里断言「无 EXIF 素材的 captured_at 为 NULL」 |
| R7 | 阈值/模型/价格不硬编码 | 仅来自 `core/config.py` + `pricing.json`；门禁 grep 禁止字面量 |
| R8 | 分享页不含 GPS | 分享投影构造器白名单字段；门禁用用例断言响应中无 `latitude/longitude` |

---

## 5. 索引与容量假设

- 单 trip 上限假设：5,000 素材 / 60 事件 / 200 页。SQLite 轻松，PG 更轻松。
- 相似检测 O(n²) 在 5,000 上用 numpy 位运算约 12.7M 次比较，秒级；默认再加「同日 ±6h」窗口进一步降量（可配置 `similar_scope`）。
- `assets.captured_at` 允许 NULL，排序时 NULL 置于末尾并进待确认组。

---

## 6. 迁移策略

Alembic，`services/app/db/migrations/`。约定：

1. 每次 schema 变更必须有 downgrade。
2. 不用 PG 方言类型（UUID/JSONB/ARRAY/TSVECTOR），以便 SQLite 开发态直跑。
3. 测试库从空库 `upgrade head` 建，确保迁移链可用（门禁项）。
