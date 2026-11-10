# 05 大模型工作流、事实约束与成本

对应 PRD §6 / §9.2 / §11。

---

## 1. 统一调用接口

```python
class AIClient(Protocol):
    provider: str
    model: str

    def json_call(
        self,
        purpose: str,                  # outline | chapter | caption | rerank
        schema: dict,                  # JSON Schema，来自 packages/contracts
        system: str,
        user_blocks: list[dict],       # [{type:'text',...} | {type:'image', asset_ref, storage_key}]
        max_output_tokens: int,
    ) -> AIResult: ...
```

- 适配器：`mock` / `openai` / `gemini`。`mock` 由确定性规则生成合法 JSON（固定随机种子），用于**开发、CI 与断网演示**。
- 模型名与价格永远来自配置，不写死在业务代码里（PRD §6.1）。
- 每次调用写 `ai_calls`：provider / model / prompt_version / 图片张数与像素 / token / 成本 / 耗时 / 原始响应 / 错误（PRD §9.2 要求的 7 项，一项不少）。
- `AI_MONTHLY_BUDGET_USD=0` 时适配器直接返回 `budget_blocked`，不发起网络请求。花不花钱必须是一次显式配置动作。

---

## 2. 第一次调用：整趟理解

输入（结构化，无原始文件）：
- Trip：日期范围、天数、时区来源、素材计数（照片/视频/重复/相似组/无时间/无 GPS）
- Day 列表 + 每 Day 事件数
- Event 列表：时间、`location_name` 来源、坐标**仅在服务端用于计算「是否同城」后丢弃**、场景标签、素材数、置信度
- 每个事件 1–3 张 `thumb_1024`（仅代表图候选，去重后）

输出（严格 JSON Schema，`packages/contracts/outline.schema.json`）：

```json
{
  "trip_title": {"text": "...", "fact_level": "inference", "evidence": ["trip:t1"]},
  "subtitle":   {"text": "...", "fact_level": "vision"},
  "story_arc":  "一段 40–80 字的整体叙述",
  "chapters": [
    {
      "day_index": 2,
      "chapter_title": {"text": "..."},
      "lead": {"text": "...", "fact_level": "inference", "evidence": ["event:e12","event:e13"]},
      "event_order": ["e12", "e13"],
      "highlight_event_id": "e12",
      "closing": {"text": "..."}
    }
  ],
  "recommended_template": {"template_id": "editorial-serif", "reason": "..."},
  "uncertainties": ["无法确认第二天上午的活动性质"]
}
```

硬约束（在 prompt 与校验器双重把关）：
- `event_order` 的 id 必须来自输入集合，不得虚构事件。
- 章节必须覆盖所有 Day（除非该 Day 素材 < 阈值，则显式标注「素材较少」）。
- `trip_title` 若基于推断，`title_source='ai_suggested'`，UI 显示为「建议标题，可修改」，**不得直接当事实写进封面**（PRD §3.1）。

---

## 3. 第二次调用：章节生成

按章节并发（并发上限 3），每章输入：本章事件（含代表图 2–4 张）、大纲上下文、全局标题、地点名与其来源。

输出：

```json
{
  "chapter_title": {...},
  "lead": {...},
  "events": [
    {"event_id": "e12", "heading": {...}, "body": {...},
     "captions": [{"asset_id": "a33", "text": {...}}],
     "photo_order": ["a33", "a34", "a35"]}
  ],
  "closing": {...}
}
```

约束：
- `asset_id` 必须在本章候选集内（校验器拦截越界引用）。
- `photo_order` 只能重排候选，不能新增。
- 图注不得描述照片中不可见的内容（如「他笑得很开心」→ 无证据 → 拦截）。

---

## 4. 事实分级与确定性校验

PRD §6.4 的三档在 `02-data-model.md §3.3` 已定。落地为 `ai/factcheck.py`，**纯规则，不调用模型**，检查项：

| 规则 | 处理 |
|---|---|
| F1 数字白名单 | 文本中的数字/日期/时长/数量，必须能在事实集中找到（`trip.start_date/end_date`、`event.start_time`、素材计数、`第N天`）。找不到 → 违规 |
| F2 情绪与感官词 | 黑名单正则（好吃/美味/震撼/心情/舍不得/难忘/人山人海/热情好客/累但快乐…）→ 除非 `fact_level='inference'` 且该句**不含**第一人称体验断言，否则违规 |
| F3 人物与关系 | 出现人名（非 `users.display_name`）或亲属/同伴关系词 → 违规（v1 不接受用户输入人物信息） |
| F4 地点来源 | `location_source='ai_inference'` 的地点名不得出现在 `fact_level='fact'|'vision'` 的句子中；`unknown` 地点不得出现具体地名 |
| F5 越界引用 | `event_id`/`asset_id` 不在允许集合 → 违规 |
| F6 空事实禁写 | 无 GPS 且无地点名时，不得出现「位于/坐落于/在……附近」 |

违规处理链：
1. 自动修复：删除该分句，保留其余（最多 2 轮）；
2. 仍违规 → 降级为「留白」措辞（去掉该句），并记录；
3. 校验结果整体写入 `magazine_documents.validation`，UI 可查看「本文有 2 处描述因缺乏素材证据被省略」——**诚实优先于完整**。

对应 PRD §13.5「不出现明显虚构的旅行经历」：由一个可测试的校验器保证，而不是靠 prompt 祈祷。

---

## 5. 成本控制

### 5.1 硬性手段（不依赖人自觉）

| 手段 | 实现 |
|---|---|
| 重复文件不重复分析 | `is_primary=0` 直接复用 keeper 结果 |
| 相似组先聚类再选图 | 每组最多 1 张进 AI 候选 |
| 低分辨率先判 | 输入永远 `thumb_1024`，不传原图 |
| 按事件组织输入 | 一次章节调用 = 一章，不整趟塞满 |
| 结果落库复用 | `ai_calls.request_hash` 命中则跳过（同 trip 重复生成不重复付费） |
| 预算闸门 | 月预算 0 默认拦截；单 trip 预算超限中止并标记 |
| 只在需要时补调用 | 章节生成失败仅重跑该章 |

### 5.2 成本记账

`pricing.json`（版本化，带 `effective_date`）：

```json
{
  "version": 1,
  "effective_date": "2026-01-01",
  "llm_text":  {"per_1k_input_usd": 0.0, "per_1k_output_usd": 0.0},
  "llm_image": {"per_megapixel_usd": 0.0},
  "storage":   {"per_gb_month_usd": 0.0},
  "egress":    {"per_gb_usd": 0.0},
  "render":    {"per_pdf_page_usd": 0.0}
}
```

- 初始值全 0 是刻意的：未确认价格前不做任何假设，避免「以为免费」的幻觉。
- 每次实际接入付费服务后才填真实价目，并在报告中标注来源与日期。
- `/api/trips/{id}/cost` 返回按 category 聚合的表格：类别 / 数量 / 单价 / 金额（PRD §11「每个旅行项目都应该能计算出实际成本」）。

### 5.3 单趟成本预测公式（写进报告，供设置预期）

```
cost ≈ N_unique_images × (thumb 转码成本)
     + chapters × (代表图张数 × 图元成本 + prompt tokens × 文本价)
     + pdf_pages × 渲染成本
     + (storage_gb × 月数 × 存储单价) + egress_gb × 流量单价
```
500 张照片 / 3 天 / 12 事件 / ~30 页 的典型行程，AI 端只有「1 次大纲 + 3 次章节」共 4 次调用，图输入约 40–60 张缩略图——这是刻意压出来的量级。

---

## 6. Prompt 管理

- 目录 `services/app/ai/prompts/v1/{outline,chapter,factcheck_hints}.md`，含 front-matter（`version`, `model_hint`, `changelog`）。
- 改动 prompt 必须升版本号，`ai_calls.prompt_version` 记录，便于 A/B 与回滚。
- Prompt 内不含具体模型名，不使用供应商专有参数语法；适配器负责翻译。
- 每次改 prompt 附带一条 fixture 输入快照 + 期望结构（结构断言，不断言具体文案）。

---

## 7. 供应商数据合规检查清单（接入前必过）

PRD §10.10 要求。接入任何一家前，在 `docs/ai-provider-review.md` 记录并确认：

1. 是否用 API 数据训练模型（能否关闭）；
2. 保留期限（30 天 / 0 天）；
3. 处理区域（是否跨境）；
4. 删除接口与生效时效；
5. 是否支持零保留模式（ZDR）；
6. 图片计费口径（按图/按像素/按 token）。

**未完成上述确认，`AI_PROVIDER` 保持 `mock`。**
