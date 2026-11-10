# Travel Magazine（AI 旅行杂志生成平台 · A 版 MVP）

用户上传旅行照片和视频，系统自动整理时间线、识别地点与事件、挑选代表照片，用大模型写出一份旅行杂志：在线可看、可下载 PDF、可分享。

**当前状态：阶段 0 完成 —— 素材处理纵向切片已跑通（上传 → 元数据 → 去重 → 画质 → 缩略图 → 一屏摘要）。**

---

## 1. 现在能做什么

| 能力 | 状态 | 说明 |
|---|---|---|
| 账号、会话、数据隔离 | ✅ | scrypt 密码、httpOnly Cookie、越权统一 404 |
| 创建旅行项目 | ✅ | 名称 + 时区 |
| 上传照片/视频 | ✅ | 单请求上传、真实进度条、拖拽、失败不扩散 |
| 魔数校验 | ✅ | 伪装成 `.jpg` 的可执行文件被拒（415），不写存储 |
| SHA-256 完全重复检测 | ✅ | 内容寻址存储 + `ref_count`，重复文件共用一份对象、复用分析结果、只形成 1 个重复组 |
| EXIF / GPS 提取 | ✅ | 纯 Python（Pillow）；允许缺失；`(0,0)` 视为无 GPS |
| 时间来源分级 | ✅ | exif 1.0 > 文件名 0.8 > mtime 0.2（mtime 不写拍摄时间） |
| pHash 相似分组 | ✅ | 64 bit DCT + Union-Find 连通分量，按天增量重建；只分组不删素材 |
| 画质四指标 | ✅ | 分辨率 / 清晰度 / 曝光 / 可用性，仅作辅助，不淘汰素材 |
| 三档缩略图 | ✅ | 320 / 1024 / 2048 WebP，**派生图剥离全部元数据** |
| 派生图访问 | ✅ | HMAC 能力签名 URL，原图请求一律 403 |
| 任务队列 + worker | ✅ | DB 抢占、退避重试、幂等重放、视频降级 |
| 一屏摘要 | ✅ | 天数/照片/视频/重复组/无时间/无 GPS/待处理 |
| 分片上传 + 断点续传 | ⬜ 阶段 1 | 协议与 `upload_sessions` 表已定稿 |
| 事件聚类 | ✅ 阶段 2 纵切 | 四信号评分 + 稀疏素材按半天成段；代表图有差异下限 |
| 杂志排版 | ✅ 阶段 4 纵切 | 封面/概览/日开篇/事件页/结束页，网页与打印共用组件 |
| PDF 下载 | ✅ 阶段 4 纵切 | 23 页 / 8MB，页数经门禁校验；**文字是位图，不可选中** |
| AI 理解与写作 | 🟡 仅手动适配器 | 结构与事实分级已跑通；供应商接入与事实校验器未做 |
| 分享链接 | ⬜ 阶段 4 | 白名单投影与吊销机制已定稿（docs/06） |

---

## 2. 文档

| 文档 | 内容 |
|---|---|
| [docs/01-architecture.md](docs/01-architecture.md) | 分层、运行时归属、选型 ADR、目录结构、流水线 |
| [docs/02-data-model.md](docs/02-data-model.md) | 四层数据结构完整 DDL、语义约定、8 条红线 |
| [docs/03-media-pipeline.md](docs/03-media-pipeline.md) | 上传、EXIF/GPS、去重、相似、画质、缩略图 |
| [docs/04-event-clustering.md](docs/04-event-clustering.md) | 四信号边界评分、DBSCAN、置信度、代表图 |
| [docs/05-ai-facts-cost.md](docs/05-ai-facts-cost.md) | 模型接口、两次调用、事实校验器、成本记账 |
| [docs/06-magazine-render-share.md](docs/06-magazine-render-share.md) | Block 结构、模板、PDF 页数校验、分享投影 |
| [docs/07-roadmap-gates.md](docs/07-roadmap-gates.md) | 阶段退出标准、四道门禁断言、验收归属 |
| [docs/08-prd-v1.1.md](docs/08-prd-v1.1.md) | **V1.1 需求方案**：数据结构增量、事件识别规则、确认流程、缓存、质量指标、优先级、成本方法 |
| [docs/09-jp-compliance.md](docs/09-jp-compliance.md) | 日本市场合规：APPI 义务映射、委託 vs 第三者提供、数据流红线、上线 Gate |
| [docs/10-vendor-japan.md](docs/10-vendor-japan.md) | 日本区域供应商核实（2026-11）：Bedrock 三档路由、Azure 滥用监控、比较矩阵 |
| [eval/README.md](eval/README.md) | 20 组真实素材的评测清单格式与跑法 |

---

## 3. 运行

```bash
# 依赖（首次）
python -m venv services/.venv
services/.venv/Scripts/pip install -r services/requirements.txt
npm --prefix apps/web install

# 建库
cd services && .venv/Scripts/python -m alembic upgrade head && cd ..

# 三个终端
npm run dev:api       # http://localhost:8000
npm run dev:worker    # 处理素材
npm run dev:web       # http://localhost:3000
```

打开 http://localhost:3000 → 注册 → 新建旅行 → 拖入照片。

**默认零付费**：`AI_PROVIDER=mock`、存储走本地磁盘、`AI_MONTHLY_BUDGET_USD=0`。真实模型调用需要显式改配置才会被允许。

### 环境变量

复制 `.env.example` 为 `.env`（默认值即可跑）。数据库默认 `data/app.db`，对象存储默认 `storage/`，两者都已 gitignore。

---

## 4. 测试与门禁

```bash
npm run verify        # G1 语法 + G2 回归（含 next build）+ G3 红线 + G4 产物
npm run verify:fast   # 跳过 next build
```

当前结果：

- **G1 语法**：`node --check` + `python compileall` — PASS
- **G2 回归**：29 个 pytest 用例 + 空库 `alembic upgrade head` + `next build` — PASS
- **G3 红线**：7 项静态断言 — PASS
  - 原文件无删除路径 / AI 只能见 `thumb_1024`·`poster` / 对外 DTO 无经纬度 /
    未知不被 `now()` 顶替 / 模型名与聚类阈值不硬编码 / 密钥与 `.env` 不入库
- **G4 产物**：PDF 属阶段 4，**SKIP（不是通过）**

端到端（真实进程，非 TestClient）：

```bash
npm run fixtures                                   # 生成 41 个合成素材
services/.venv/Scripts/python scripts/smoke_e2e.py --limit 0
# 41 素材 / 40 图 1 视频 / 重复组 1 / 无时间 2 / 无 GPS 3 / 3 天 / 处理 0 / 失败 0
```

---

## 5. 已知问题（诚实清单）

1. **分片上传未实现**：大文件（>几百 MB）单请求上传在弱网下容易失败，恢复需要重传整个文件。阶段 1 第一项。
2. **HEIC 只能识别类型**：未装 `pillow-heif` 时无法生成缩略图，素材仍入库（元数据未知）。
3. **视频元数据降级**：本机无 ffmpeg，视频只有文件信息与文件名时间，没有时长/封面帧/GPS。
4. **相似组只在同一自然日内比较**（`similar_scope=day`）：跨天的相似画面不会合并。这是为了不把不同城市的相似建筑并成一组，代价是跨天连拍会漏。
5. **相似组不折叠显示**：目前只是打标签，网格里 4 张连拍仍占 4 格。折叠成「1 张 + ×4」的交互在阶段 2 与代表图选择一起做。
6. **前端是客户端渲染**：首屏不走 SSR，分享页 SEO 在阶段 4 一起解决。
7. **`next start` 需要先 `next build`**：`npm run dev:web` 用 dev 模式可省这一步。
8. **PDF 门禁为 SKIP**：没有产物就不能算通过，交付说明里单列。

---

## 6. 设计上最关键的六个决定

1. **Event 由「时间 × 地点 × 视觉 × 场景」四信号加权切分**，信号缺失就重归一化权重，不填 0、不猜。
2. **5 公里硬约束**：视觉再像也绝不合并远距离素材。
3. **重复和相似只做引用与去重，永不删除素材**；内容哈希 + `ref_count` 保证删一个不影响另一个。
4. **原文件与派生图分区存储**，发给模型的只能是 `thumb_1024`，且 payload 里没有经纬度。
5. **每条文案带 `fact_level` + 证据 id**，配纯规则校验器拦截编造；拦不住就留白。
6. **AI 成本默认锁死**，`mock` 适配器让全链路零费用可跑通。

---

## 7. 下一阶段

**阶段 1（素材处理补全）**：分片上传 + 断点续传、相似组落库、待确认组管理、500 张素材端到端 ≤ 3 分钟的实测。
真实素材验收走 `eval/README.md` 的清单流程。
