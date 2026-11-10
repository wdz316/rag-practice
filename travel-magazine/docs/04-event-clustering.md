# 04 旅行事件聚类

对应 PRD §5。这是整个产品最重要的智能模块，也是最容易「看起来能用其实全错」的地方。

核心立场：**宁可少合并，不可错合并。** 证据不足就不要下结论，交给用户看。

---

## 1. 输入

两类素材进入两套流程：

| 类别 | 判定 | 处理 |
|---|---|---|
| 主时间轴 | `captured_at` 有值且 `time_source ∈ {exif, video_meta, filename}` | 参与切分 |
| 待确认组 | `captured_at IS NULL`，或 `time_source='mtime'` | 进入 `date IS NULL` 的 Day，不算事件主体 |

主时间轴按 `(captured_at ASC, id)` 稳定排序，不依赖文件名。

---

## 2. 四种信号

| 信号 | 度量 | 缺失时 |
|---|---|---|
| 时间间隔 `T` | `gap_min = (t_b - t_a)` 分钟 | 不会缺失（主时间轴必有时间） |
| 地理位移 `G` | Haversine 米 | GPS 缺失 → **该信号不参与，权重重归一化**，不填 0 |
| 视觉变化 `V` | `hamming(phash_a, phash_b) / 64` | phash 缺失 → 不参与 |
| 场景变化 `S` | `1 - jaccard(tags_a, tags_b)` | 标签缺失 → 不参与 |

> 「GPS 相同就认定同一事件」是明确禁止的（PRD §5.2）：`G=0` 只说明「没移动」，不说明「没换活动」。所以 `G` 的贡献上限被截断（见下）。

> **真实素材实测（2020-12 vivo X30，39 张）**：整趟旅行 **0 张带 GPS**，且没有 `OffsetTimeOriginal`。这不是边缘情况——国内安卓机把定位权限关掉就是常态。所以**「无 GPS 旅行」必须是一等公民，不是降级路径**：
> - 只有 `T` 与 `V` 可用时，权重归一到 `w_t=0.67 / w_v=0.33`，`cut_threshold` 需要按这个组合单独标定（阶段 2 用真实素材调），不能沿用四信号都齐全时的 0.55；
> - 事件标题不能编造地点，只能用「上午 / 午后 / 傍晚 + 素材特征」这类留白式标题；
> - 杂志的 `map` 页在这类旅行上**永不生成**，这是正确行为，不是缺陷。

---

## 3. 边界评分

对时间轴上相邻两张素材 `(a, b)` 计算：

```
T = clamp(gap_min / t_gap_full, 0, 1)          # t_gap_full 默认 45
G = min(clamp(dist_m / d_move_full, 0, 1), g_cap)   # d_move_full 默认 800m，g_cap=0.9
V = hamming/64   if gap_min >= t_visual_min    # 默认 15 分钟，短间隔不做视觉切分
    else 0
S = 1 - jaccard(tags_a, tags_b)

S_boundary = (w_t*T + w_g*G + w_v*V + w_s*S) / (w_t + w_g + w_v + w_s)
```

默认权重 `w_t=0.40, w_g=0.30, w_v=0.20, w_s=0.10`。
缺失的信号连同其权重一起从分母剔除；若可用信号覆盖权重 < 0.5，`needs_review=true` 且置信度打折。

切分规则：

```
if gap_min >= t_gap_hard      -> 强制切（默认 240 分钟）
if dist_m  >= d_hard          -> 强制切（默认 5000 米，且 V 不能覆盖）
if S_boundary >= cut_threshold -> 切（默认 0.55）
```

`d_hard` 那条是硬约束：**两张照片相隔 5 公里，即使长得一模一样，也绝不同事件**（PRD §5.4「不同地点的相似建筑」）。

---

## 4. 流程

```
1. 主时间轴排序
2. Day 归属：local_date（trip.timezone）
3. 地理聚类：每个 Day 内对 GPS 点做 DBSCAN
      eps = d_cluster_m（默认 300m，Haversine 预计算距离矩阵）
      min_samples = k_min（默认 3）
      → 每个点得到 cluster_id 或 -1（噪声）
      纯 Python 实现（~40 行），不引入 scikit-learn
4. 逐 Day 线性扫描，按 §3 切分 → 候选事件段
5. 段后处理：
   a. 合并：相邻段若同 geo cluster 且段间 gap < t_merge_min（默认 12min）→ 合并
   b. 拆分：段跨度 > max_event_hours（默认 4h）→ 从最大 gap 处二分，递归
   c. 吸收：噪声点（cluster=-1）若前后 10 分钟内属于同段 → 并入
   d. 丢弃：成员 < min_event_assets（默认 2）的段不建事件，素材标 orphan_asset
      （不删除，进「其他素材」池）
6. 建事件：标题由规则先给「地点 + 活动」占位（如「第 2 天 · 上午 · 清水寺一带」），
   等 AI 阶段改写；location_name 来自 GPS 反向地理编码/已知景点表，缺失则 NULL
7. 代表图初选（§6）
8. 置信度 + review_flags
```

---

## 5. 置信度

```
edge_conf = clamp(0.40 + 0.60 * |S_boundary - cut_threshold| / 0.5, 0, 1)
coverage  = 可用信号权重 / 全部权重
event_conf = mean(相邻边界 edge_conf) * (0.6 + 0.4*coverage)
```

- `event_conf < conf_review_threshold`（默认 0.60）→ `needs_review=1`。
- Day 的第一段 / 最后一段，缺少「进/出边界」，只用单边置信度，并在 `reason` 里记录。
- `classification_confidence` 落库，UI 上只呈现为「较确定 / 建议核对」，不显示伪精确小数。

---

## 6. 代表图选择（初选）

在事件内部先按相似组去重（**每组最多进 1 张**，这是「杂志里不出现大量雷同照片」的第一道闸）：

```
c  = 中心度：1 - mean(hamming(p_i, p_j)/64)      # 最能代表这个事件的典型画面
d  = 多样性：1 - max(hamming(p_i, kept_j)/64)    # 与已选图差异越大越好
n  = 叙事价值：是否首图/末图(0.3) + 是否画面有人物标签(0.3) + 是否地点切换点(0.4)
q  = quality_score
score = 0.35q + 0.25c + 0.15d + 0.15n + 0.10r     # r = 模板槽位适配（横竖比）
```

贪心选取：先取最高分，然后每轮用 `d` 惩罚重复构图，取 1 封面 + 3~6 主要 + 若干候选，全部写 `event_assets.role`。

> **画质必须先做事件内归一化（真实素材实测结论）**：同一台 vivo X30 拍的 39 张，`quality_score` 中位数 **0.975**、最低 **0.750**、p25 已经是 **0.942**。绝对分值几乎拉不开差距，直接当权重输入等于给噪声加权。阶段 2 实现时按事件内 z-score（或 min-max）归一，再叠加一个绝对下限（如 0.5）用来排除真正糊掉/全黑的画面。跨事件、跨设备不可比。

阶段三再由 LLM 从候选里重排（PRD §7 第一阶段：算法初筛 → 模型选择），LLM 只能**在候选集内**调整顺序，不能引入未候选的素材。

---

## 6.1 稀疏素材：按半天成段（真实素材逼出来的规则）

一天素材少于 `sparse_day_max_assets`（默认 12）时，不再用上面的边界评分，改按
「深夜 / 清晨 / 上午 / 中午 / 下午 / 傍晚 / 晚上」成段，相邻时段间隔 < `sparse_merge_min`（默认 60 分钟）再合并。

理由（39 张真实素材实测）：一天只有 5–10 张时，按 45 分钟切分会切出 **21 个单张事件**——那是流水账不是杂志；
按半天成段得到 14 个事件，接近人讲这一天的粒度。这类事件标 `algorithm_version='cluster-v1-sparse'`，
来源不含糊。

代价也要承认：同一天里不同活动的照片可能被并进同一段（实测 12-03 中午把「客栈藤篮 / 动物 / 竹林路 / 棕榈」并成了一段）。
素材密度正常（每天十几张以上）时不会走这条路径。

## 6.2 版面冗余 ≠ 相似图

pHash 只能判断「整张图看起来像不像」，判断不了「同一锅换个角度拍的三张」。
真实素材实测：那三张火锅特写两两 pHash 距离 **28~30**，算法认为彼此不同，读者只觉得重复。

所以分两层解决：
- **聚类层**：`rep_min_distance`（默认 14）保证代表图之间差异足够；
- **排版层**：同一事件内，拍摄时间相隔 < 2 分钟的画面，一页最多出一张（`compose._page_photos`）。

## 7. 配置（唯一真源）

`services/app/cluster/config.py` 定义 dataclass，默认值集中一处，并序列化进 `trips.cluster_config`：

```python
@dataclass(frozen=True)
class ClusterConfig:
    version: int = 1
    # 时间
    t_gap_full: float = 45.0        # 分钟，达到即 T=1
    t_gap_hard: float = 240.0
    t_visual_min: float = 15.0
    t_merge_min: float = 12.0
    # 距离
    d_move_full: float = 800.0
    d_hard: float = 5000.0
    d_cluster_m: float = 300.0
    k_min: int = 3
    # 视觉
    phash_threshold: int = 8
    similar_scope: str = "day"      # day | trip
    # 权重
    w_t: float = 0.40
    w_g: float = 0.30
    w_v: float = 0.20
    w_s: float = 0.10
    # 切分
    cut_threshold: float = 0.55
    g_cap: float = 0.9
    # 段
    max_event_hours: float = 4.0
    min_event_assets: int = 2
    conf_review_threshold: float = 0.60
    # 稀疏素材（阶段 2 实测新增）
    sparse_day_max_assets: int = 12
    sparse_merge_min: float = 60.0
    # 代表图之间的最小差异
    rep_min_distance: int = 14
```

**所有阈值必须可注入**：`cluster_trip(trip, config=...)`，测试用极端配置驱动行为变化，而不是断言某一个魔法数字。

---

## 8. 正确性防线（测试）

合成时间轴测试（不依赖真实照片，构造 `Asset` 元组即可）：

| 场景 | 期望 |
|---|---|
| 09:00–09:40 同点连续拍 20 张 | 1 个事件 |
| 同点，10:00 与 12:30 两簇 | 2 个事件 |
| 相距 6km，时间连续，画面相似 | **必须 2 个事件**（V 不得覆盖 d_hard） |
| 全部无 GPS | 正常出一批事件，全部 `needs_review`（覆盖率不足） |
| 20% 无时间 | 有时间的照常聚类，无时间的进 `date NULL` Day，一条都不丢 |
| 单张孤图 | 不成事件，`orphan_asset` flag，素材仍在 |
| 阈值翻转 | `cut_threshold` 调到 0.95 → 事件数下降；调到 0.1 → 上升（证明可配置生效） |
| 跨时区倒流 | 产生 `time_conflict`，但不死循环、不丢素材 |

评测指标（对 20 组真实素材 + 若干合成 fixture）：
- B-cubed precision / recall / F1（事件分组对比人工标注）；
- 事件数偏差、日期归属准确率；
- 代表图人工盲评（PRD §13 要求人工，不自动评分）。

`eval/` 提供 `manifest.json`（素材路径 + 人工标注）+ `eval_report.py` 生成 PRD §13 要求的那张表。
