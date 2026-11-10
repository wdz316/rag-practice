# 03 素材预处理流水线

对应 PRD §4。原则：**能用确定性算法算的，绝不交给模型**；算不出来的，允许为空。

> **实现状态（阶段 0）**：单请求上传已跑通（`POST /api/trips/{id}/assets`），分片与断点续传的协议、表结构（`upload_sessions`）已定稿但**尚未实现**，放在阶段 1。其余（EXIF/GPS、SHA-256 去重、pHash、画质、三档缩略图、派生图剥离元数据）均已实现并有测试。

---

## 1. 上传

### 1.1 协议

```
POST /api/trips/{tripId}/upload-ticket        -> {ticket, expires_at}   （HMAC，10min，绑定 trip+user）
POST /api/uploads                             -> {upload_id, chunk_size, received_parts}
     body: {file_name, file_size, mime_type, client_file_key}
PUT  /api/uploads/{id}/parts/{n}              -> {received}              （body 为原始切片二进制）
GET  /api/uploads/{id}                        -> {received_parts}        （断点续传查询）
POST /api/uploads/{id}/complete               -> {asset_id}
DELETE /api/uploads/{id}                      -> 204
```

- `client_file_key = sha1(name|size|lastModified)`，配合 `UNIQUE(trip_id, client_file_key)` 实现**刷新页面后自动秒续**：用户重选同一批文件，前端先批量 `POST /api/uploads` 探活，已存在则只补缺失分片。
- 分片大小默认 8 MiB；并发 3；失败按 1s/2s/4s 退避重试 3 次，再标记该文件失败并继续下一个（**单文件失败不影响整批**）。
- 前端只用 `File.slice()` 取片，切片送进 `fetch` 后即可被 GC，**不把整个文件读进 ArrayBuffer**（PRD §4.1 明确要求）。
- 类型校验双端：前端按扩展名+MIME 预筛，后端按魔数（`python-magic` 的轻量替代：手写 JPG/PNG/HEIC/MP4/MOV 头部特征）复验。不允许的类型直接拒绝，不写存储。
- 大小校验：`MAX_UPLOAD_BYTES` 单文件上限 + 每 trip 累计上限，超限返回明确错误。

### 1.2 完成时（ingest 任务）

1. 分片合并 → 边合边算 SHA-256（不二次读盘）→ 写 `trips/{trip}/orig/{sha[:2]}/{sha}/original{ext}`。
   用内容哈希做目录，天然让完全重复文件只落一份盘（换文件名也不会多存一份）。
2. `storage_objects` upsert + `ref_count += 1`。
3. 若同 trip 内已存在相同 `file_hash` 且已分析：新 asset `is_primary=0`，复制 keeper 的 `phash/quality/visual_tags`，跳过后续分析（省钱也省时）。
4. 生成缩略图（见 §5），写真 `asset_files`。
5. 重算磁盘 sha256 与记录比对（R1），写入 `processing_status='ingested'`。

---

## 2. 元数据提取

| 来源 | 手段 | 缺失时 |
|---|---|---|
| 图片 EXIF | `piexif` + Pillow `getexif()`（含子 IFD GPS/Exif） | 允许全空 |
| HEIC | `pillow-heif`（可选依赖） | 未安装 → 元数据未知，缩略图用占位 |
| 视频 | `ffprobe -print_format json -show_format -show_streams` | `FFMPEG_PATH` 为空 → 只记 `file_size/mime`，标 `needs_ffmpeg` |
| 拍摄时间兜底 | 文件名模式：`IMG_20240315_142233`、`PXL_20240315_142233xxx`、`Screenshot_20240315-142233`、`VID_20240315_142233` | `mtime` 只标来源（confidence 0.2），**不写 captured_at** |
| 时区 | `OffsetTimeOriginal` / GPS 位置的 `timezonefinder`（可选依赖，离线） | `time_confidence ×0.9`，并写 `time_conflict` 观察项 |

提取字段：`captured_at/offset`、`lat/lon`、`width/height`、`camera_model`、`duration`（视频）、`orientation`（仅用于缩略图，不改原文件）。

**不做的**：不根据路线猜测行程、不从文件名猜地点、不按 mtime 推断「旅行开始日期」。

GPS 清洗（避免明显错值）：`|lat|≤90`、`|lon|≤180`，且 `(0,0)` 视为无 GPS（大量设备会把未定位写成 0,0，这是已知坑）。

---

## 3. 完全重复检测

- 判据唯一：`SHA-256(文件字节)`，流式 1 MiB 分块计算。
- 同 trip 内按 `file_hash` 分组 → `asset_groups(kind='exact')`，`keeper` = 最早上传的一行。
- 存储层：同哈希天然同 key，`ref_count` 计数，**删一个不影响另一个**。
- 后续 AI 输入按 `is_primary=1` 去重，重复文件不产生额外 token。
- 验收目标：识别率 100%（哈希等价，天然精确）。

---

## 4. 相似检测

### 4.1 算法

- pHash 64 bit：灰度 → 32×32 → DCT-II → 取左上 8×8（去直流）→ 与中位数比较 → 64 bit。
- 索引：把 64 bit 存为 `INT64`，`popcount(a XOR b)` 得 Hamming 距离。
- 分组：Union-Find，`distance ≤ phash_threshold`（默认 8）合并；同组内选 keeper = 画质分最高者。
- 范围优化：`similar_scope = day`（默认）只比较同一天及相邻日，避免把「三座不同城市的鸟居」误并；可切 `trip` 全量。
- 规模：5,000 张当天窗口内约 1–3M 次比较，numpy 向量化毫秒~秒级。

### 4.2 不使用 pHash 的场景

- 不做「同地点判定」——视觉相似 ≠ 同一地点（PRD §5.4 明确要求）。
- 不把 `phash` 一致当成「可以删」。相似组只影响：选图去重、AI 输入缩减、聚类第 3 信号。

### 4.3 实现状态：已落地（原计划阶段 2，因真实素材暴露体验问题提前）

`services/app/analyze/similar.py`：

- Union-Find 求连通分量（允许 A~B、B~C 的链式合并），阈值取 `ClusterConfig.phash_threshold`（默认 8）；
- **增量维护**：每张素材 ingest 完只重建它所在的那一天（`similar_scope=day`），避免每传一张就全量 O(n²)；
- 组内 keeper = 画质最高者，成员记录与 keeper 的 Hamming 距离；
- 只对 `is_primary=1` 的素材分组：完全重复的副本已有自己的组，不重复计数；
- 幂等：`rebuild_similar_groups()` 可重复调用；历史数据用 `scripts/regroup_similar.py` 补跑。

**与「完全重复」在界面上的区别**（真实用户会问，必须说清）：

| | 判据 | 落库 | 界面文案 |
|---|---|---|---|
| 完全重复 | SHA-256 字节相同 | `asset_groups.kind='exact'`，共用存储对象 | 「完全重复」 |
| 相似 | pHash Hamming ≤ 8 | `asset_groups.kind='similar'`，各自独立存储 | 「相似 4 张」 |

真实素材实测（vivo X30 连拍 4 帧）：字节各不相同（4 个不同 SHA），pHash 两两距离 `0,2,2,2,2,0`，
正确归为 1 组 4 张，且**一张都没有被删除**。

---

## 5. 画质分析

四路指标，全部输出 0..1，加权得 `quality_score`，明细存 `quality_breakdown`：

| 指标 | 算法 | 备注 |
|---|---|---|
| 分辨率 `q_res` | `clamp(min(w,h)/1080, 0, 1)` | 缩略图/截图天然低分 |
| 清晰度 `q_sharp` | 灰度 Laplacian 方差 `v`，`q = clamp((log10(v) - a) / (b - a), 0, 1)`，`a=1.0, b=3.0` | 阈值按分辨率归一；纯色/夜景会低分 |
| 曝光 `q_exp` | `clip_ratio = 过曝像素(<5) + 欠曝像素(>250) 占比`；`q = 1 - clamp(clip_ratio/0.2,0,1)`，再乘 `1 - |mean_luma-128|/128 * 0.5` | 检测直方图双端堆积 |
| 可用性 `q_use` | `min(w,h) >= 720` 且不是纯色（std < 3） | 纯色/坏图直接 0 |

`quality_score = 0.25 q_res + 0.40 q_sharp + 0.20 q_exp + 0.15 q_use`

> **真实素材实测（39 张 vivo X30，16MP）**：`min=0.750 / p25=0.942 / median=0.975 / max=0.996`，均值 0.949。
> 结论有两条：
> 1. **排序方向是对的**——最低分确实是灯下那只手的抖动照、浅景深茶碗、蒸汽重的蒸碗；
> 2. **绝对值不可跨场景比较**——现代手机照片集中在 0.93~1.00，用绝对分做权重等于给噪声加权。阶段 2 选代表图时必须**事件内归一化**，再用绝对下限（0.5）兜住真正废片。
>
> 另一个必须承认的事实：这套指标衡量的是「技术画质」，**不衡量叙事价值**。菜单牌比水煮鱼清晰，不代表它更该上杂志。所以画质权重在代表图评分里只占 0.35，且永远不单独决定去留。

**这是辅助指标，不是淘汰依据**（PRD §4.5：模糊的家庭合影可能比清晰风景更有价值）。因此：
- 画质只参与「代表图排序」的一个权重；
- 画质低于 0.25 的素材**不排除**，只是不优先当封面；
- 带人物的判定 v1 不做（不引入人脸模型），留 `visual_tags` 扩展位。

视频：无 ffmpeg 时 `quality_score=NULL`（未知，不写 0）。

---

## 6. 缩略图

| kind | 用途 | 规格 |
|---|---|---|
| `thumb_320` | 网格/确认页 | 最长边 320，WebP q78 |
| `thumb_1024` | **唯一允许发给 AI 的规格** | 最长边 1024，WebP q80，剥离全部 EXIF/GPS |
| `thumb_2048` | 杂志正文/PDF | 最长边 2048，WebP q85（PDF 建议 ≥1500px 对应 A4 半页） |
| `poster` | 视频封面（需 ffmpeg） | 取 1s 处帧，最长边 1024 |

- 生成时按 EXIF Orientation 旋转，**原文件不重写**。
- 三档缩略图都经 `exif_strip=True` 写入，杜绝 GPS 随图外泄（R5/R8 的前置条件）。
- 派生图按 `derived/{sha256[:2]}/{sha256}_{kind}.webp` 命名，内容寻址，可安全缓存。

---

## 7. 可复现与可重跑

- 所有算法带版本号（`phash_version`、`algorithm_version`），变更时升级版本并重跑，旧结果保留在字段里直到覆盖。
- `trip.analyze` 幂等：已 `analyzed` 且版本一致的素材跳过。
- 每个 trip 处理完成后写一条 `cost_entries`（存储 GB、缩略图张数、AI 调用），供 §11 成本核对。

---

## 8. 单元测试清单（阶段一必须存在）

| 用例 | 断言 |
|---|---|
| 相同字节不同文件名 | 同一 exact 组，ref_count=2，只落一份存储 |
| 无 EXIF 的 JPG | `captured_at IS NULL`、`time_source='unknown'`，仍入库 |
| GPS=(0,0) | 视为无 GPS |
| 文件名带时间 | `time_source='filename'`，local 正确解析 |
| 高糊图 / 纯白图 | 各自 `q_sharp`/`q_exp`/`q_use` 落到底部，但**仍然存在** |
| pHash 相似组 | 同一底图 + 轻微调色 → 同组；两张差异大的风景 → 不同组 |
| 中断续传 | 收 3/5 片后 `GET` 返回 `[1,2,3]`，补 2 片后 `complete` 成功 |
| 原文件不可变 | ingest 前后 sha256 一致；`asset_files` 无更新路径 |
| 非法类型 | `.exe` 改名 `.jpg` 被魔数校验拒绝，无存储写入 |
