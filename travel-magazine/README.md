# Travel Magazine（AI 旅行杂志生成平台 · A 版 MVP）

用户上传旅行照片和视频，系统自动整理时间线、识别地点与事件、挑选代表照片，用大模型写出一份旅行杂志：在线可看、可下载 PDF、可分享。

**当前状态：阶段 0（设计完成，骨架未落地）**

---

## 文档

| 文档 | 内容 |
|---|---|
| [docs/01-architecture.md](docs/01-architecture.md) | 分层、运行时归属、技术选型 ADR、目录结构、流水线、本机缺口 |
| [docs/02-data-model.md](docs/02-data-model.md) | 四层数据结构完整 DDL、语义约定（时间/日期/事实等级）、8 条红线 |
| [docs/03-media-pipeline.md](docs/03-media-pipeline.md) | 分片上传与续传、EXIF/GPS、完全重复、相似分组、画质、缩略图 |
| [docs/04-event-clustering.md](docs/04-event-clustering.md) | 四信号边界评分、DBSCAN、后处理、置信度、代表图、可配置阈值 |
| [docs/05-ai-facts-cost.md](docs/05-ai-facts-cost.md) | 统一模型接口、两次调用、事实校验器、成本记账、供应商合规清单 |
| [docs/06-magazine-render-share.md](docs/06-magazine-render-share.md) | Block 结构、两套模板、PDF 页数校验、分享白名单投影、删除 |
| [docs/07-roadmap-gates.md](docs/07-roadmap-gates.md) | 五个阶段与退出标准、四道门禁的具体断言、验收项归属 |

---

## 设计上最关键的六个决定

1. **Event 由「时间 × 地点 × 视觉 × 场景」四信号加权切分**，任一信号缺失就重归一化权重，不填 0、不猜。
2. **5 公里硬约束**：视觉再像也绝不合并远距离素材——这条直接对治「不同地点的相似建筑」。
3. **重复和相似只做引用与去重，永不删除素材**；存储层用内容哈希 + `ref_count`，删一个不影响另一个。
4. **原文件与派生图分区存储**，发给模型的只能是 `thumb_1024`，且 payload 里没有经纬度。
5. **每条文案带 `fact_level`（fact / vision / inference）+ 证据 id**，配一个纯规则的校验器拦截编造；拦截不掉就留白，不硬凑。
6. **AI 成本默认锁死**（`AI_MONTHLY_BUDGET_USD=0`），mock 适配器让全链路开发与测试零费用。

---

## 运行（阶段 0 骨架落地后生效）

```
# 依赖
python -m venv services/.venv
services/.venv/Scripts/pip install -r services/requirements.txt
npm --prefix apps/web install
services/.venv/Scripts/python -m playwright install chromium   # 仅 PDF 需要

# 三个终端
services/.venv/Scripts/python -m uvicorn app.main:app --reload --port 8000   # cwd=services
services/.venv/Scripts/python -m app.worker                                   # cwd=services
npm --prefix apps/web run dev                                                 # :3000
```

本机现状：无 Docker / Postgres / ffmpeg / exiftool，因此开发态用 SQLite + 本地磁盘，视频元数据降级，EXIF 用纯 Python 解析。**不需要开通任何付费服务。**
