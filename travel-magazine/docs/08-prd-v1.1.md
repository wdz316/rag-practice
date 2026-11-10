# V1.1 产品与技术方案（完整版）

基于 V1.0 与三轮真实素材验证（`eval/real-material-findings-01~03.md`），并按以下已定决策收敛：

- 地点：**只做城市级**，不做 POI 地理编码；无 GPS 时不允许仅凭普通场景照片推断城市；地标只作候选且必须用户确认；未确认 = 未知。
- 确认页：一键接受/忽略 AI 建议 + **有限纠错**（不提供自由拖拽、不做完整撤销栈）。
- 首发市场：**日本**。合规按 APPI 设计，中国大陆的生成式 AI 备案不作为前置条件。
- 缓存：区分 CPU 重算与模型调用；改一张照片不得触发当天全部照片的模型调用。
- 质量指标：只用可自动计算的；修改率必须与覆盖率成对考核。
- 视频：作为 1 个素材 + 1 张封面帧，不做关键帧序列。
- 渲染：事件识别与选图之后尽早做一次竖切，网页与 PDF 共用数据与模板。

本文是需求方案，不含代码。尚未验证的假设在 §10.2 单列。

> **状态：V1.1 已冻结（2026-11）。** 不再新增功能；下一轮工作以第一组真实素材（50–100 张）的
> 测试结果为准，按实际结果修改事件识别、选图与生成流程，而不是继续扩方案。
>
> **法人主体：待定。** 不设日本法人、不设境外公司；成立主体不是第一阶段的前置条件。
> 开始收费前需先确认在留资格与資格外活動許可（见 `docs/09` §7 上线 Gate）。

---

## 1. 数据结构

### 1.1 四层骨架（不变）

```
Trip ─┬─ TripDay ── Event ── EventAsset ── Asset
      ├─ Asset ── AssetFile ── StorageObject
      ├─ AssetGroup ── AssetGroupMember   (exact | similar)
      ├─ PlaceCandidate ── (确认后写回 Event.location_name)
      ├─ EventOverride                     (用户纠错层)
      ├─ Confirmation                      (AI 提议 vs 用户选择)
      ├─ Evidence                          (每条对外事实的依据)
      └─ MagazineDocument ── MagazinePage ── RenderArtifact
```

### 1.2 新增表（完整 DDL）

```sql
-- 候选地点：GPS/视觉/用户三种来源，确认前不得进入正文
CREATE TABLE place_candidates (
  id          TEXT PRIMARY KEY,
  event_id    TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,              -- 城市名或地名
  level       TEXT NOT NULL,              -- city | landmark
  source      TEXT NOT NULL,              -- gps_city | vision_text | vision_landmark | user
  confidence  REAL NOT NULL DEFAULT 0,    -- 0..1；source=gps_city 时为 1.0
  status      TEXT NOT NULL DEFAULT 'proposed',  -- proposed | confirmed | rejected
  evidence    TEXT,                       -- JSON：asset_ids / 可读文字片段 / 坐标
  created_at  TEXT NOT NULL,
  UNIQUE (event_id, name)
);

-- 用户纠错层：不修改 AI 计算结果，叠加生效，可整条还原
CREATE TABLE event_overrides (
  id          TEXT PRIMARY KEY,
  trip_id     TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,              -- merge | split | exclude | adopt_unplaced
  payload     TEXT NOT NULL,              -- JSON：事件 id 列表 / 切分点 / 素材 id
  created_at  TEXT NOT NULL,
  revoked_at  TEXT                        -- 还原时置位，不物理删除（审计用）
);

-- 确认记录：计算「用户修改率」的唯一数据源
CREATE TABLE confirmations (
  id          TEXT PRIMARY KEY,
  trip_id     TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  item        TEXT NOT NULL,              -- cover | day_boundary | event_boundary | place | title
  item_ref    TEXT,                       -- event_id / day_id / candidate_id
  proposed    TEXT,                       -- JSON：AI 给的默认值
  chosen      TEXT,                       -- JSON：用户选择；NULL = 接受默认
  created_at  TEXT NOT NULL
);

-- 证据：每条可对外的事实/推断都能追到出处
CREATE TABLE evidence (
  id           TEXT PRIMARY KEY,
  trip_id      TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  subject_type TEXT NOT NULL,             -- event | page | block
  subject_id   TEXT NOT NULL,
  claim_key    TEXT NOT NULL,             -- location | time | count | narrative
  level        TEXT NOT NULL,             -- fact | vision | inference | user
  payload      TEXT,                      -- JSON：asset_ids / exif 字段 / confirmation_id
  created_at   TEXT NOT NULL
);

-- 缓存：一份表，用 cost_class 区分「纯 CPU」与「要花钱」
CREATE TABLE cache_entries (
  key_hash       TEXT PRIMARY KEY,        -- sha256(kind | content_hash | model | prompt_version)
  kind           TEXT NOT NULL,           -- image_understanding | event_grouping | representatives | copy | outline
  cost_class     TEXT NOT NULL,           -- cpu | model
  schema_version TEXT NOT NULL,
  value          TEXT NOT NULL,           -- JSON
  hit_count      INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL,
  last_hit_at    TEXT
);
```

### 1.3 字段增量

| 表 | 新字段 | 用途 |
|---|---|---|
| `trips` | `confirmation_status`（pending/confirmed/skipped） | 确认页是否走过 |
| `trips` | `overrides_version` | 有纠错时 +1，用于让「结构快照」失效 |
| `events` | `signals_used`（JSON） | 本次切分实际用到哪些信号，如 `["t","v"]` |
| `events` | `algorithm_version` | `cluster-v1` / `cluster-v1-sparse` |
| `events` | `location_source` | 必须能区分 `gps_city` / `user` / `unknown` |
| `assets` | `gps_outlier`（bool） | 明显异常的 GPS 已剔除，原始值保留 |
| `assets` | `has_readable_text`（bool） | 是否检出可读文字（决定是否给地标候选） |
| `magazine_pages` | `data_hash` | 页面数据指纹，用于判断是否需要重渲染 |

> `assets.embedding` 保留字段但不使用；CLIP 排到「后续版本」。
> 完整全量 DDL 仍以 `docs/02-data-model.md` 为准，本节只列 V1.1 增量。

### 1.4 三条数据不变量

1. **计算结果不可变**：聚类/选图结果只由输入与版本号决定；用户的修改全部落在 `event_overrides`，
   渲染时叠加。这样「还原」只是删一行，不需要撤销栈。
2. **未知是合法值**：`location_name`、`latitude`、`captured_at` 允许为 NULL，禁止用 0 或占位符填充。
3. **证据先行**：任何进入杂志的文字，都必须有 `evidence` 记录；没有证据的句子由校验器删除。

---

## 2. 事件识别与地点判断

### 2.1 信号与权重

对时间轴相邻的素材 `(a, b)` 计算边界强度：

```
T = clamp(gap_min / 45, 0, 1)
G = min(clamp(dist_m / 800, 0, 1), 0.9)      # 仅当两者都有有效 GPS
V = hamming(phash_a, phash_b) / 64            # 仅当 gap_min ≥ 15
S = 1 - jaccard(tags_a, tags_b)               # 仅当两者都有场景标签

Sboundary = Σ(w_i·x_i) / Σ(w_i)               # 只对可用信号求和
w = { t: 0.40, g: 0.30, v: 0.20, s: 0.10 }
```

| 情况 | 可用信号 | 权重归一 | `cut_threshold` |
|---|---|---|---|
| 四信号齐全 | t,g,v,s | 原值 | 0.55 |
| 无 GPS（最常见） | t,v | 0.67 / 0.33 | **0.62**（单独标定） |
| 只有时间 | t | 1.00 | 稀疏规则接管 |

**硬约束**：`gap ≥ 240min` 或 `dist ≥ 5km` 强制切分；距离约束优先于视觉相似（不同地点的相似建筑）。

### 2.2 稀疏素材（已验证的必要规则）

一天可用素材 < 12 张时，按「深夜/清晨/上午/中午/下午/傍晚/晚上」成段，相邻时段间隔 < 60 分钟则合并；
事件标 `cluster-v1-sparse`。理由：6 张/天按时间细切会得到 21 个单张事件（实测）。

### 2.3 待确认池

段内素材 < 2 且无法在 12 分钟内就近合并 → 不建事件，素材进 `unplaced`：
- 在确认页以「还有 N 张没归入任何一段」出现，可一键放入相邻段；
- 若用户不管，杂志里单独成一页「当天的其他画面」，**不丢弃、不硬编故事**。

### 2.4 置信度

```
edge_conf = clamp(0.40 + 0.60·|Sboundary - cut| / 0.5, 0, 1)
coverage  = Σ(可用权重) / Σ(全部权重)
event_conf = mean(edge_conf) × (0.6 + 0.4·coverage)
```

`event_conf < 0.60` → `needs_review=1`，进确认页「建议核对」，**但不阻塞生成**。

### 2.5 地点判断（三档，硬门禁）

| 档 | 前提 | 产出 | 门禁 |
|---|---|---|---|
| A 城市级 | 有效 GPS（非 `(0,0)`、非离群） | 坐标聚类 → **离线城市表**得城市名 | 城市名可自动写入正文，标 `fact` |
| B 地标候选 | 无 GPS，但有可读文字或极强地标特征 | 1–3 个 `place_candidates`（landmark） | **必须用户确认**；未确认按 C 处理 |
| C 未知 | 以上都不成立 | 只保留时间与场景 | **禁止出现任何具体地名** |

硬门禁（写进校验器，不靠自觉）：

1. `source ∈ {vision_text, vision_landmark}` 的候选，`status != confirmed` 时，正文不得出现该地名；
2. 无 GPS 且无 confirmed 地点时，正文不得出现「位于/在……附近/这条街」等空间断言；
3. 城市名只能来自 `gps_city` 或用户填写，**不从画面推断**（真实案例：招牌写「成都一绝」，
   按画面猜城市会直接猜错）。

地理编码：v1 只做**离线城市表**（经纬度 → 城市，随包发布，0 元、不出境）。
POI 级（高德/腾讯/Google/Nominatim）全部不做——成本、资质、条款都不可控。

---

## 3. 确认页：交互与边界

### 3.1 目标

- 用户在 **≤ 5 次操作、≤ 60 秒** 内可以点「确认生成」；
- 不改任何东西也能生成（全部走 AI 默认）；
- 但保留**纠正明显错误**的能力。

### 3.2 一屏结构（自上而下）

| 区块 | 内容 | 默认 |
|---|---|---|
| ① 封面 | 3 张候选（缩略图），已选 1 张 | AI 推荐 |
| ② 结构 | 按天列出事件：`1日 · 19:02–22:32 · 5 张`，附建议标记 | AI 结果 |
| ③ 地点 | 仅有候选的事件：`12.04 上午 → 人民公园? [确认] [换一个] [跳过]` | 全部未确认 |
| ④ 待归入 | `还有 2 张没归入任何一段` → `[放入上一段] [留在其他画面]` | 留在其他画面 |
| ⑤ 主操作 | `确认生成` / `跳过确认，直接用 AI 结果` | — |

### 3.3 允许的操作（有界，全部可一键还原）

| 操作 | 入口 | 影响 | 是否调用模型 |
|---|---|---|---|
| 选封面 | ① 点选 | 只换图，重渲染 | 否 |
| 接受「合并这两段」 | ② 建议旁按钮 | 写 `event_overrides.merge` | 否（复用已有文案） |
| 接受「在这里拆开」 | ② 建议旁按钮 | 写 `split` | 否 |
| **排除某段**（明显是误拍的连拍/废片） | ② 行尾 | 该段不进入杂志 | 否 |
| 把待归入素材放进相邻段 | ④ | 写 `adopt_unplaced` | 否 |
| 确认/否决地点候选 | ③ | 改 `place_candidates.status` | 否 |
| 改旅行标题 | ① 顶部 | 文本 | 否 |
| 还原为 AI 建议 | 每项旁 | 撤销该条 override | 否 |

### 3.4 明确不做

- 自由拖拽照片到任意事件；
- 拖动调整页面顺序 / 版式；
- 逐张审核照片；
- 完整撤销栈（用「还原为 AI 建议」代替，语义是单条撤销，成本极低）。

### 3.5 为什么用「覆盖层」而不是「修改结果」

- 用户改完不需要重算聚类：`event_overrides` 在渲染时叠加，计算层保持干净；
- 「还原」= 删除/作废一条 override，不需要记历史；
- 重新聚类（比如又传了照片）时，override 尽量按素材集合重新匹配，匹配不上就提示用户。

### 3.6 决策记录

每次确认写入 `confirmations`（AI 提议 + 用户选择）。这是「用户修改率」的唯一来源，
也用于后续优化默认值——**不要靠感觉改 prompt**。

---

## 4. 缓存与重新生成

### 4.1 两类成本，两条链

| 类别 | 例子 | 键 | 代价 |
|---|---|---|---|
| CPU 产物 | 缩略图、phash、画质、EXIF | 文件 sha256 + 算法版本 | 毫秒～百毫秒/张 |
| 模型产物 | 图片理解、分组说明、文案、大纲 | 内容哈希 + 模型 + prompt 版本 | 每次真金白银 |

**核心约束：改一张照片，只允许对「这张照片」做模型调用**，当天其他照片必须命中缓存。

### 4.2 操作 → 成本矩阵（这张表就是验收标准）

| 操作 | CPU 重算 | 模型调用 | 说明 |
|---|---|---|---|
| 改一段文案 | 重排版 | **0** | 文案单独存，改文本不碰图 |
| 换封面 | 重排版 | **0** | |
| 接受合并 / 拆分 / 排除 | 结构重算 + 重排版 | **0** | 复用已有事件文案 |
| 待归入素材入段 | 该段代表图重选 + 重排版 | **0** | |
| 确认地点候选 | 重排版 | **0** | |
| 重写某一段 | 0 | **1**（该事件） | 用户显式请求 |
| 重新生成整篇 | 0 | 1 次大纲 + 每章 1 次 | 需二次确认 |
| 新增 50 张照片 | 新图 CPU + 当天分组重算 | **= 新增图片数**（理解） + ≤2 次章节 | 老照片命中缓存 |
| 删除一张照片 | 分组重算 | **0** | 其余命中 |

### 4.3 键的定义

```python
image_key  = sha256(thumb_1024_bytes + model + prompt_version + "image_understanding")
group_key  = sha256(sorted(asset_ids) + cluster_config_version + algorithm_version)
rep_key    = sha256(sorted(event_member_ids) + rep_config_version)
copy_key   = sha256(event_facts_snapshot + prompt_version + tone)   # 事实快照：时间/地点/张数/场景
outline_key= sha256(structure_hash + prompt_version)
```

- 排版**不缓存**：纯函数（结构 + 文案 + 模板版本）→ 页面，重渲染即可。
- 缓存命中写 `hit_count`，用于观察「重复付费」有没有发生。

### 4.4 预算闸门

每个任务声明 `max_model_calls`。执行前累计预计调用数，超限直接中止并回报「本次预计 X 次、上限 Y 次」，
不允许「先烧完再说」。月预算默认 0（`AI_MONTHLY_BUDGET_USD=0` 时拒绝真实调用）。

---

## 5. 质量指标

六项指标，全部可自动计算或按固定抽样流程计算；**不接受「凭感觉」的验收**。

| # | 指标 | 公式 / 数据来源 | 验收标准 | 频次 |
|---|---|---|---|---|
| 1 | 事件分组准确率 | B-cubed F1（precision/recall 基于素材对）｜数据：人工标注的 5 组素材 | ≥ 0.75 | 每组素材一次 |
| 2 | 事件内素材覆盖率 | `Σ|入事件素材| / |有可靠时间的素材|`｜数据：DB 自动 | ≥ 0.85 | 每次生成 |
| 3 | 代表图质量 | A/B 盲评胜率（AI 选 vs 同事件随机选）｜数据：人工，每组素材抽 5 个事件 | ≥ 70%（n≥100 次判断） | 每组素材一次 |
| 4 | 相似照片重复率 | 同刊内 `pHash<14` 的图片对 / 全部图片对（不含声明的呼应）｜DB 自动 | ≤ 5% | 每次生成 |
| 5 | 事实准确率 | 抽样 50 句人工判定（fact/vision/inference 是否成立 + 有无越界断言）｜人工 | 错误率 ≤ 2% | 每组素材一次 |
| 6 | 用户修改率 | `|confirmations.chosen ≠ proposed| / |可修改项|` | ≤ 15% 且 ≤ 5 项/趟 | 每次生成 |

### 5.1 「可修改项」的定义（分母）

```
opportunities = 1（封面） + |days|（日边界） + |events|（事件边界） + |place_candidates| + |events|（标题）
```

一页 3 项与一页 30 项不可比，所以必须用「机会数」而不是「照片数」做分母。

### 5.2 成对考核（防止指标被刷）

**只有「覆盖率不降 **且** 修改率下降」才算进步。** 否则「少给几个事件」就能让修改率变好看。

### 5.3 不采用的指标

- 「同一事件的照片完整率」：无标注时算不出来，改用 #2；
- 「自动故事质量分」：会奖励套话，改用人工盲评（#5 + 人工阅读）。

### 5.4 评测集（分级推进，不一次做 20 组）

| 阶段 | 素材量 | 标注 | 目的 |
|---|---|---|---|
| **第 1 轮（当前）** | 1 组，50–100 张 | 只标事件边界与地点 | 拿到基线，暴露真实问题 |
| 第 2 轮 | 视第 1 轮结果，扩到 3 组 | 同 | 验证规则是否泛化 |
| 第 3 轮 | 最终 5 组（四类中的代表性组合） | 同 | 验收 |

**标注独立性**：标注必须在**看不到 AI 结果**的前提下完成（先标、后跑），否则指标会自我实现。
工具用 CSV/Excel 即可，不做内部标注系统。

> 不追求 20 组全覆盖：40 小时内做不完的标注工作，等于没做。

---

## 6. 第一版功能清单

### 6.1 必须实现

| 模块 | 内容 |
|---|---|
| 账号与隔离 | 邮箱登录、数据按 user 隔离、删除整趟旅行（含存储清理） |
| 上传 | 单请求上传（分片留到后续）、类型/大小校验、失败可重试 |
| 素材处理 | SHA-256 去重、EXIF/GPS、三档缩略图、pHash、画质 |
| 结构 | Trip / Day / Event / Asset + 待确认池 |
| 事件识别 | 四信号 + 稀疏规则 + 置信度 + `signals_used` |
| 选图 | 相似组去重、差异下限、版面预算（一页 1 大 2 小） |
| 地点 | 城市级（离线城市表）+ 地标候选（需确认）+ 未知 |
| 确认页 | 一屏、≤5 次操作、可跳过、覆盖层纠错 |
| 文案 | 按章生成 + `fact_level` + 事实校验（拦截编造，允许留白） |
| 渲染 | 一套模板（Block 驱动）+ 网页 + PDF，共用数据 |
| 缓存 | 内容哈希 + 成本记账 + 预算闸门 |
| 可解释 | 时间/地点/句子三类依据可查（后台存，前台按需展示） |

### 6.2 可简化实现

| 功能 | v1 简化版 | 后续 |
|---|---|---|
| 上传 | 单请求 | 分片 + 断点续传 |
| 视频 | 1 素材 + 1 封面帧 | 关键帧理解 |
| 地点 | 城市级离线表 | POI 级 + 地理编码 |
| 地标识别 | 只对代表图、只给候选 | 全量 + 置信度校准 |
| 质量评测 | 自动指标 + 抽 5 组人工 | 全量盲评 |
| 分享 | 只读链接 + 吊销 | 权限与统计 |

### 6.3 明确不做（写进文档，防止蔓延）

POI 地理编码、地图交互、视频剪辑与关键帧序列、CLIP 向量聚类、自由拖拽编辑器、
模板市场、社交、支付、多人协作、自研模型、多语言、移动 App、半成品入口
（导航里出现但点了没反应的按钮）。

---

## 7. 日本市场的合规与供应商评估

单独成文：

- **[docs/09-jp-compliance.md](09-jp-compliance.md)** —— APPI 义务映射、数据流红线、上线 Gate；
- **[docs/10-vendor-japan.md](10-vendor-japan.md)** —— 2026-11 核实的供应商比较
  （Bedrock 的 In-Region / `jp.` Geo / Global 三档路由、Azure 滥用监控 30 天与豁免审批等）。

三条结论：

1. **优先让数据留在日本**：Bedrock 用 In-Region 或 `jp.` Geo（禁止 `global.`）；Azure Japan East 需
   先获批 Modified Abuse Monitoring（这是人工审批，不是开关，不能写进承诺）。
2. 只发送 1024px 派生图、剥离 EXIF/GPS，**永不发送原图**。
3. 供应商必须书面确认：不用于训练、保留期、删除请求、子处理者清单。缺一项不采用。
4. 「服务器在日本」不构成合规证明；判断依据是**受领者所在地 + 海外主体能否访问**（含人工审阅）。

---

## 8. 成本估算方法（有限启动资金）

### 8.1 单趟成本结构

```
C_trip = C_storage + C_cpu + C_model + C_render

C_storage = (原始GB + 缩略图GB) × 存储单价 × 月数
C_cpu     = 图片数 × 单张处理秒数 × 机器成本/秒     # 自托管时近似 0（闲置即成本）
C_model   = Σ(调用次数 × (输入图片像素单价 + 文本 token 单价))
C_render  = 页数 × 单页渲染成本                      # 本机 Chrome 时近似 0
```

模型调用的规模上限（架构已保证）：

```
调用次数 ≈ 1（大纲） + 章节数（按天/事件分组，通常 3–6） + 地点候选（仅代表图，0–3）
图片输入 ≈ 大纲 10 张 + 每章 4 张 ≈ 30–35 张 1024px 缩略图
```

### 8.2 报价表：不填就不许上线

`pricing.json` 的每个字段在拿到**书面报价**前保持 0；报告中显示「未定价」而不是「$0」。
禁止在方案/演示里编造单价。

### 8.3 分阶段花钱策略

| 阶段 | 花钱方式 |
|---|---|
| 阶段 1–2（整理与分组） | **0 元**：全部 CPU，`AI_PROVIDER=mock` |
| 阶段 2.5（渲染竖切） | **0 元**：假文案 + 本机 Chrome |
| 阶段 3（确认页） | **0 元** |
| 阶段 4（文案） | 先用 mock 跑通全链路，再买 5 趟素材的额度做真实对比 |
| 阶段 5（打磨） | 只对通过验收的素材集付费复跑 |

### 8.4 观测

`ai_calls`（逐次：provider/model/图片数/token/耗时/金额）+ `cost_entries`（按类别汇总）+
单趟成本页。要求：任何一次生成结束，都能回答「这趟花了多少、花在哪」。

---

## 9. 与 V1.0 的主要变化

| 类别 | 变化 |
|---|---|
| 删除 | POI 地理编码、地图交互页、视频关键帧、CLIP 聚类、分享统计、模板市场（v1） |
| 修改 | 事件识别补 `signals_used` 与稀疏规则；地点改三级门禁；代表图加差异下限与版面预算；PDF 从「最后」提前到「阶段 2.5 竖切」 |
| 新增 | `place_candidates`、`event_overrides`、`confirmations`、`evidence`、`cache_entries`；确认页「覆盖层 + 单条还原」；六项可计算指标；日本合规评估；预算闸门 |
| 收敛 | 确认页操作白名单（8 项），明确禁止自由拖拽/撤销栈 |
| 顺序 | 1 整理 → 2 识别/选图 → **2.5 渲染竖切** → 3 确认页 → 4 文案与校验 → 5 打磨 |

---

## 10. 技术风险与待验证假设

### 10.1 技术风险

| # | 风险 | 影响 | 缓解 |
|---|---|---|---|
| 1 | 稀疏素材（<10 张/天）分组粒度粗 | 故事碎片化 / 并错活动 | 半天成段 + 确认页纠错；不承诺事件数 |
| 2 | 地标识别误报 | 编造地点，最伤信任 | 只作候选 + 必须确认 + 校验器拦截 |
| 3 | PDF 为位图 | 不可搜索/选中 | 阶段 5 换自托管 Chromium；页数门禁已就位 |
| 4 | 日本境内推理的可用性与配额 | 可能被迫越境 | 供应商矩阵 + 越境移転同意流程预留 |
| 5 | HEIC / 无 ffmpeg | 部分素材降级 | 依赖可选安装；失败不影响入库 |
| 6 | 单 worker 吞吐 | 500 张约 3 分钟 | 可接受；后续按需并行 |
| 7 | 修改率被「做得更少」刷低 | 指标失真 | 与覆盖率成对考核 |
| 8 | 供应商条款变化 | 合规结论过期 | 每次接入/续约留存条款版本与日期 |

### 10.2 待验证假设（未验证前不得写进对外承诺）

1. 「一屏 ≤5 次操作、≤60 秒」用户能接受——**没有做过用户测试**。
2. 事件分组 B-cubed F1 ≥ 0.75 可达——**目前没有人工标注**，只有 39 张的真实体感。
3. 代表图 A/B 胜率 ≥70% 可达——**未做盲评**。
4. 日本境内区域能覆盖所选模型且价格可接受——**未取得报价**。
5. 「减少操作」能换来更低的修改率——需实测。
6. 稀疏规则在 20–50 张/天的真实行程上是否仍然必要——目前只有 6 张/天的极端样本。
