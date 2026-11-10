# 01 技术架构

对应 PRD §9 / §14。本文只描述「怎么分层、怎么部署、为什么这么选」，数据细节见 `02-data-model.md`。

---

## 1. 分层与运行时归属

```
┌───────────────────────────────────────────────────────────────┐
│ apps/web   Next.js 15 (App Router, TS, Tailwind)              │
│  · 上传客户端（切片 + 断点续传 + 进度）                        │
│  · 素材整理摘要 / 冲突确认页                                    │
│  · 杂志在线预览、打印视图（唯一的模板真源）                     │
│  · 分享页 /s/{token}（只读公开投影）                            │
│  · 前端只调 API，自身不连数据库（见下方阶段 0 说明）             │
└───────────────┬───────────────────────────────────────────────┘
                │ HTTP（内部 HMAC 签名 + 用户会话转发）
┌───────────────▼───────────────────────────────────────────────┐
│ services/api  FastAPI（Python 3.12）— 唯一 DB 写入方            │
│  · trips / days / events / assets / magazine / share 的 REST   │
│  · 分片上传接收（直接写对象存储）                               │
│  · 会话与权限（user_id 作用域）                                 │
│  · 任务入队（写 jobs 表）                                       │
├───────────────────────────────────────────────────────────────┤
│ services/worker  同一代码库的独立进程（python -m app.worker）   │
│  · ingest → analyze → cluster → ai → compose → render_pdf      │
│  · 图像算法（Pillow / numpy / imagehash）                      │
│  · AI 适配层（mock / openai / gemini）                         │
│  · Playwright/Chromium 打印 PDF                                │
└───────────────┬───────────────────────────────────────────────┘
                │
        ┌───────▼────────┐        ┌──────────────────┐
        │ SQLite(dev)    │        │ ObjectStore      │
        │ Postgres(prod) │        │ localfs(dev)     │
        └────────────────┘        │ S3 / R2(prod)    │
                                  └──────────────────┘
```

**关键约束：只有一个写入方。** Next.js 永不直连数据库，避免两套 ORM / 两处迁移导致 schema 漂移。这也正好满足 PRD「各模块通过明确的数据结构通信」。

> **阶段 0 的简化**：页面都是客户端渲染，浏览器带 Cookie 直接调 FastAPI，图片走能力签名 URL（不依赖跨站 Cookie）。服务端渲染（分享页 SEO、首屏直出）留到阶段 4 与 `/s/{token}` 一起做，那时再补 Next 服务端转发。这一简化不影响任何数据边界，只影响首屏渲染方式。

**为什么 API 和 worker 同库不同进程**：worker 跑 CPU 密集的图像任务，不能阻塞 HTTP；但两者共享模型与配置，拆成两个包会引入跨包版本对齐成本。同一 `services/` 包内两个入口最省。

---

## 2. 技术选型 ADR

| 决策 | 选择 | 理由 | 被否方案 |
|---|---|---|---|
| 前端 | Next.js 15 + TS + Tailwind | PRD 指定；SSR 让杂志在线预览可分享、可 SEO 控制 | Vite SPA（分享页要额外 SSR 层） |
| 媒体处理 | Python + Pillow/numpy/imagehash | 图像算法是 A 版核心模块（PRD §4），Python 生态最短路径；本机已装 Pillow | Node + sharp（可行，但 Laplacian/曝光统计要手撸 raw buffer） |
| DB 驱动 | SQLAlchemy 2.0 + Alembic | 一套模型同时跑 SQLite 与 Postgres | Prisma（Python 侧无法复用） |
| DB 开发态 | SQLite 文件 | 本机无 Docker/Postgres，零安装即可跑；**PG 专用类型一律不用**（UUID→TEXT，JSONB→JSON，无 pgvector） | Docker Compose（可用但阻断首次启动） |
| 任务队列 | 数据库表 `jobs` + `SELECT ... WHERE status='queued'` 原子抢占 | 不引入 Redis/Celery，零额外服务；数据量与并发都是单用户级 | Celery/RQ（多一个常驻服务与运维面） |
| 对象存储 | 自建 `ObjectStore` 接口，dev=localfs | 满足 PRD「可替换、低成本」；上线前不改业务代码 | 直接写 S3 SDK（到处散落） |
| PDF | Playwright + Chromium 打印 | 与网页预览共用同一 React 模板，视觉零漂移 | 手写 PDF 库（排版等于重写一遍浏览器） |
| AI | 统一 `AIClient` 协议 + `mock` 适配器 | 无 Key 也能全链路跑通与测试；换供应商不改业务 | 直接调 SDK（PRD §9.2 明确禁止） |

### 2.1 已知的本机缺口

| 依赖 | 状态 | 处理 |
|---|---|---|
| Docker / Postgres | 缺失 | SQLite 跑开发；上线切 PG 只改 `DATABASE_URL`，迁移由 Alembic 覆盖 |
| ffmpeg / ffprobe | 缺失 | 视频元数据（时长/GPS/封面帧）降级：记录 `needs_ffmpeg` 标记，仍可入库、排序、入事件；装上后重跑即可补齐 |
| exiftool | 缺失 | 用纯 Python：`pillow` + `piexif` 读 EXIF/OffsetTime/GPS；HEIC 走 `pillow-heif`（可选装，缺失时降级为「元数据未知」） |
| 付费服务 | **一律未开通** | AI 默认 `AI_PROVIDER=mock`，存储默认本地磁盘，PDF 本地渲染。**零费用可跑通全链路** |

---

## 3. 目录结构

```
travel-magazine/
├─ apps/web/                     # Next.js
│  ├─ app/
│  │  ├─ (auth)/login/
│  │  ├─ trips/                  # 列表 / 新建
│  │  ├─ trips/[tripId]/         # 上传、摘要、事件确认、生成
│  │  ├─ magazine/[docId]/       # 在线杂志
│  │  ├─ magazine/[docId]/print/ # 打印视图（给 Playwright 用）
│  │  └─ s/[token]/              # 公开分享（隔离投影）
│  ├─ components/magazine/       # 模板 + Block 渲染器（唯一真源）
│  ├─ lib/api.ts                 # BFF 客户端（注入会话 + HMAC）
│  └─ lib/upload.ts              # 分片上传（Blob.slice，不进内存）
├─ services/
│  ├─ app/
│  │  ├─ main.py                 # FastAPI 入口
│  │  ├─ worker.py               # 任务消费循环
│  │  ├─ core/                   # config, logging, security, storage
│  │  ├─ db/                     # models.py, session.py, migrations/
│  │  ├─ api/                    # routers: auth, trips, uploads, assets, events, magazine, share
│  │  ├─ ingest/                 # hash, exif, thumbnails, dedupe
│  │  ├─ analyze/                # phash, quality, similarity groups
│  │  ├─ cluster/                # days, geo, segmentation, representatives
│  │  ├─ ai/                     # client.py, adapters/, prompts/v1/, factcheck.py
│  │  ├─ compose/                # outline → magazine_pages(blocks)
│  │  ├─ render/                 # playwright pdf
│  │  └─ services/               # 每个模块一个 service（业务编排）
│  └─ tests/
├─ packages/contracts/           # JSON Schema（AI 输出、Block、配置），前后端共用
├─ eval/                         # 20 组真实素材的评测清单与报告脚本
├─ scripts/                      # make_fixture_trips.py, eval_report.py
├─ verify/run.cjs                # 门禁（见 07 文档）
├─ storage/                      # dev 对象存储（gitignore）
└─ data/                         # dev SQLite（gitignore）
```

---

## 4. 处理流水线

一次上传触发的任务链（全部幂等，可重放）：

```
trip.ingest    逐素材：sha256 流式计算 → 归档原文件 → 读 EXIF/GPS → 生成缩略图
                → 写 asset_files + storage_objects(ref_count)
trip.analyze   全 trip：pHash、画质评分、完全重复组、相似组（复用 keeper 结果）
trip.cluster   建 Day → 地理聚类 → 时间线分段 → 事件 → 代表图初选 → review_flags
trip.ai_outline     LLM#1：整体理解 + 大纲 + 章节 + 模板推荐
trip.ai_chapters    按章节并发 LLM#2：标题/导语/事件描述/图注
trip.compose   outline → magazine_pages（Block 数组）+ 事实校验
trip.render_pdf     Playwright 打印 → render_artifacts(pdf)
```

- **任务粒度**：`ingest` 按素材拆成 `asset.ingest`（单素材失败不拖垮整趟）；`analyze`/`cluster` 以 trip 为单位（需要全局视图）。
- **幂等键**：`jobs` 上 `(trip_id, type, payload_hash)` 唯一，重复入队直接复用。
- **抢占**：`UPDATE jobs SET status='running', worker_id=?, heartbeat_at=? WHERE id=(SELECT id FROM jobs WHERE status='queued' AND run_after<=? ORDER BY priority, id LIMIT 1) AND status='queued'`——SQLite 与 PG 都原子。
- **心跳与回收**：心跳超 120s 的任务被重置为 `queued`，`attempts+1`，指数退避。
- **可恢复**：任何阶段重跑都从 DB 现状继续（已 `ingested` 的素材跳过；已 `analyzed` 的复用）。

---

## 5. 会话、权限与内部调用

- 登录：邮箱 + 密码（argon2id），会话表存 `token_hash`，httpOnly + SameSite=Lax Cookie。
- 数据隔离：所有查询强制走 `scoped(user_id)` 帮助函数，测试里有专门的越权用例（用 B 用户读 A 的 trip 必须 404）。
- 浏览器直传：web 端先 `POST /api/trips/{id}/upload-ticket` 拿短期票据（HMAC，10 分钟，绑定 trip + 用户），浏览器带着票据把切片打到 FastAPI，避免大文件穿过 Next 进程。
- 内部打印：worker 取 `GET /magazine/{docId}/print?t=...`（HMAC，60 秒，绑定 docId），Playwright 渲染。打印路由拒绝匿名访问。

---

## 6. 环境变量（`.env.example` 全量）

```
# 基础
APP_ENV=dev
DATABASE_URL=sqlite:///../data/app.db
SESSION_SECRET=change-me
INTERNAL_HMAC_SECRET=change-me
PUBLIC_WEB_ORIGIN=http://localhost:3000
API_ORIGIN=http://localhost:8000

# 存储：localfs | s3
STORAGE_DRIVER=localfs
STORAGE_ROOT=../storage
# S3_* 留空，默认不启用

# 媒体
FFMPEG_PATH=            # 空 => 视频元数据降级
MAX_UPLOAD_BYTES=5368709120
UPLOAD_CHUNK_SIZE=8388608

# AI：mock 不产生任何费用
AI_PROVIDER=mock
AI_MODEL=
OPENAI_API_KEY=
GEMINI_API_KEY=
AI_MONTHLY_BUDGET_USD=0     # 0 = 硬性禁止真实调用，防误烧钱

# 渲染
PLAYWRIGHT_BROWSER=chromium
```

`AI_MONTHLY_BUDGET_USD=0` 是刻意的：默认状态下真实模型调用会被 AI 适配层直接拒绝，必须显式改数字才能花钱——对应 PRD §14 第六条。

---

## 7. 本地运行（下一阶段落地后生效）

```
# 一次性
python -m venv services/.venv && services/.venv/Scripts/pip install -r services/requirements.txt
npm --prefix apps/web install

# 三个终端
services/.venv/Scripts/python -m uvicorn app.main:app --reload --port 8000   # cwd=services
services/.venv/Scripts/python -m app.worker                                  # cwd=services
npm --prefix apps/web run dev                                                # :3000
```

---

## 8. 明确不做（防止范围蔓延）

地图 SDK、视频剪辑、社交、支付、创作者市场、自由拖拽编辑器、CLIP 向量、多租户团队协作。
数据模型里为它们留了位置（`assets.embedding`、`magazine_pages.blocks` 可扩展），但不写代码。
