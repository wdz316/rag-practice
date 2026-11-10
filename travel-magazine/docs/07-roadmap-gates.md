# 07 路线图与门禁

对应 PRD §12 / §13 / §14。每个阶段都以「能跑 + 能测 + 有交付说明」结束，不做半成品堆叠。

---

## 阶段 0：骨架与门禁（当前）

| 交付 | 状态 |
|---|---|
| 架构 / 数据模型 / 流水线 / 聚类 / AI / 渲染 六份设计文档 | ✅ |
| 仓库骨架（web / services / contracts / eval / verify） | ⬜ |
| Alembic 首版迁移 = 02 文档 DDL | ⬜ |
| `verify/run.cjs` 四道门禁可跑 | ⬜ |
| 合成 fixture 生成器（带 EXIF/GPS 的假旅行） | ⬜ |
| 最小可运行纵向切片：登录 → 建 trip → 传 1 张图 → 生成缩略图 → 看到素材卡 | ⬜ |

**退出标准**：`npm run verify` 全绿；`make dev` 三个进程起来后浏览器能完成上述切片。

---

## 阶段 1：素材处理（PRD §12 第一阶段）

- 用户/会话/权限隔离
- 分片上传 + 断点续传 + 进度 + 失败重试
- SHA-256 去重（共享存储对象 + ref_count）
- EXIF/GPS/尺寸/相机/时长提取，缺失允许
- pHash 相似分组
- 画质四指标
- 缩略图三档 + 派生图剥离 EXIF
- Trip / Day / Asset 落库，按时间排序
- 素材整理摘要页（日期/照片数/视频数/重复数/相似组数/无时间/无 GPS）

**退出标准**：PRD §13 的 1、2、4、8、9 项自动化通过；500 张素材端到端 ≤ 3 分钟（本机）。

---

## 阶段 2：事件聚类（PRD §12 第二阶段）

- 地理 DBSCAN + 时间线边界评分 + 后处理
- 事件、代表图初选、置信度、review_flags
- 待确认组（无时间素材）管理
- 用户一次性确认页（不是逐张）

**退出标准**：04 文档 §8 的 8 个场景全部为自动化用例；合成 fixture 上 B-cubed F1 ≥ 0.75（真实素材人工评估单独记录）。

---

## 阶段 3：AI（PRD §12 第三阶段）

- `AIClient` + mock 适配器 + 预算闸门
- 大纲调用 + 章节调用 + JSON Schema 校验
- 事实校验器（F1–F6）+ 自动修复
- `ai_calls` / `cost_entries` 记账
- `/api/trips/{id}/cost` 报告

**退出标准**：`AI_PROVIDER=mock` 全链路跑通；事实校验器用例全过（含 6 类违规样本）；接入真实供应商的合规清单填写完成。

---

## 阶段 4：杂志（PRD §12 第四阶段）

- 两套模板 + 共享 Block 渲染器
- compose（大纲 → 页面 + 溢出校验）
- 在线预览 / 打印视图 / PDF（页数校验）
- 分享链接（白名单投影 + 吊销）
- 错误处理与重试 UI

**退出标准**：PRD §13 的 3、6、7 项通过；分享页安全断言通过；PDF SHA256 可复现（同 doc 两次渲染字节级一致）。

---

## 门禁设计（`verify/run.cjs`）

对应全局研发纪律的四道门禁，落到本项目的具体检查：

### G1 语法门禁
- `node --check` 覆盖所有改动的 `.js/.cjs/.ts`（TS 走 `tsc --noEmit`）
- `python -m compileall -q services/app` + `ruff check`（若安装）

### G2 回归门禁
- `pytest services/tests -q` 必须 exit 0
- 迁移链检查：空库 `alembic upgrade head` 成功
- `next build` 成功（阶段 0 起）

### G3 红线门禁（静态断言，最关键）

| 检查 | 断言 |
|---|---|
| 原文件保护 | `storage/*/orig/` 只出现在 ingest 与 TripDeletionService 中；`ObjectStore.delete` 仅被 `services/trip_deletion.py` 调用 |
| 无删除原图 | grep 全仓无 `unlink(` / `rm_tree` 出现在 `ingest/`、`analyze/`、`cluster/` |
| AI 只见派生图 | `ai/` 目录下不得出现 `'orig'` 或 `original` 关键字；图片入参必须经 `derived_key()` |
| 无坐标外泄 | `share/` 与 `public_projection` 代码中不得出现 `latitude`/`longitude` 字段映射 |
| 未知保持未知 | 无 `COALESCE(` + `now()` / `datetime.now()` 组合 |
| 不硬编码 | 禁止字面量模型名（`gpt-`、`gemini-`）、禁止魔法阈值（`0.55`/`800`/`45` 硬写在 `cluster/` 之外） |
| 无密钥入库 | `git grep -nE 'sk-[A-Za-z0-9]{20,}'` 为空；`.env` 不在版本库 |

### G4 构建门禁
- 生成一次真实 PDF，`pypdf` 读页数 == 期望（需要 Chromium 已安装；未安装时门禁输出 `SKIP(需本机安装 Playwright Chromium)` 并明确标记，不谎报通过）

### 门禁输出格式

```
[PASS] G1 syntax        (34 files)
[PASS] G2 regression    (128 tests, 0 failed, 3.2s)
[FAIL] G3 redline       ai/openai.py:41 引用了 'original' 存储键
[SKIP] G4 build         Playwright Chromium 未安装
```

任何 `FAIL` 阻断交付；`SKIP` 必须在交付说明中单列。

---

## PRD §13 验收项的落地归属

| # | 验收目标 | 自动化 | 人工 |
|---|---|---|---|
| 1 | 完全重复识别≈100% | ✅ 哈希用例 | — |
| 2 | 不出现未授权删除 | ✅ 门禁 G3 | — |
| 3 | 无日期顺序错误 | ✅ 排序/时区用例 | 真实素材抽查 |
| 4 | GPS 缺失不丢素材 | ✅ 用例 | — |
| 5 | 无明显虚构经历 | ✅ 事实校验器 | 盲评故事 |
| 6 | 不出现大量雷同照片占版面 | ✅ 相似组去重用例 | 盲评排版 |
| 7 | PDF/网页布局正常 | ✅ 页数一致性 | 视觉确认（本机无视觉模型，需真机截图） |
| 8 | 上传失败可恢复 | ✅ 断点续传用例 | — |
| 9 | 成本可记录 | ✅ 成本聚合用例 | 对账 |
| 10 | 故事质量 | — | ✅ 人工盲评（PRD 明确要求） |

20 组真实素材由用户提供，走 `eval/manifest.json` + `scripts/eval_report.py` 产出 PRD §13 那张表。

---

## 成本与合规节奏

| 时机 | 动作 |
|---|---|
| 现在 | 只用本地资源：SQLite / 本地磁盘 / mock 模型 / 本机 Chromium。**零付费** |
| 阶段 3 前 | 提交 AI 供应商合规清单（05 文档 §7）与预估月成本，等用户确认 |
| 上线前 | 对象存储与 Postgres 的月度成本测算，等用户确认后再开通 |
| 始终 | `AI_MONTHLY_BUDGET_USD` 默认 0，花钱必须显式改配置 |

---

## 明确不做（v1 边界，防止蔓延）

CLIP 向量聚类、视频理解与剪辑、复杂地图交互、自由拖拽编辑器、多人协作、模板市场、社交与支付、自研模型。
数据模型已预留位置（`assets.embedding`、`blocks` 可扩展），但不写实现。
