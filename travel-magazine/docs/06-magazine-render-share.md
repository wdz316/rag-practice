# 06 杂志渲染、PDF 与分享

对应 PRD §8 / §10。核心原则：**AI 只产出数据，排版由确定性渲染器负责**，模板受约束、不做自由拖拽。

> **实现状态（阶段 4 的第一条纵切）**：
> - compose 已实现：封面 / 概览（含目录与照片条）/ 每日开篇 / 事件跨页 / 结束页，一页最多 1 张大图 + 2 张小图；
> - 渲染已实现：`/magazine/[docId]` 网页预览与 `/magazine/[docId]/print` 打印视图共用同一套 React 组件；
> - PDF 已实现，但**用逐页截图合成**（192dpi），不是矢量打印 —— 原因见 §4 的实现备注；
> - 分享链接、模板切换、撤销/重排仍未实现。

---

## 1. 单一真源：Block 数据结构

AI 与聚类只输出「内容」，不做 HTML。内容被编译成 Block 数组落库（`magazine_pages.blocks`），模板只负责「怎么画 Block」。

```ts
type Copy = { text: string; fact_level: 'fact'|'vision'|'inference'; evidence?: string[] }

type Block =
  | { type: 'heading';   level: 1|2|3; text: Copy }
  | { type: 'kicker';    text: Copy }                                   // 小标签，如「第 2 天」
  | { type: 'paragraph'; text: Copy }
  | { type: 'lede';      text: Copy }                                   // 首段放大
  | { type: 'pullquote';  text: Copy }
  | { type: 'photo';     assetId: string; slot: 'hero'|'full'|'half'|'third'; caption?: Copy; focus?: 'center'|'top'|'bottom' }
  | { type: 'photoGrid'; assetIds: string[]; layout: '2'|'3'|'2+1'|'mosaic' }
  | { type: 'facts';     items: { label: string; value: string }[] }     // 天数/素材数/地点数
  | { type: 'route';     items: { day: string; time: string; label: string; detail: string }[] }  // 行程线，不需要坐标
  | { type: 'map';       points: { name: string; x: number; y: number }[] }  // 归一化坐标，非真实经纬度（v1 未实现）
  | { type: 'divider' }
  | { type: 'caption';   text: Copy; assetId?: string }
```

- `photo` 只引用 `assetId`，渲染时按页面槽位向 `asset_files` 取最近可用规格（优先 `thumb_2048`，其次 `thumb_1024`）——**永远不读原图**。
- `map` 的 `x/y` 是在服务端把坐标投影到画布后的归一化值；**前端页面与分享页都不出现经纬度**（R8）。无可靠 GPS（`geo_confidence < 0.7`）时整个 Block 不生成。
- **`route` 而不是 `map`**：真实素材 39/39 全无 GPS。没有坐标画不出真地图，硬画就是编造地理位置。
  v1 用「时间顺序的行程线」：节点顺序与停留是真的，地名只取照片里可读的招牌/牌匾，其余用事件标题兜底，
  识别出来的地标单独标「（推断）」。要真地理地图，只有三条路且都需决策：用户手工标点、接地理编码服务、模型猜地标（会错）。
- `Copy.fact_level`：短文本（图注、小标题）用浅点线；正文与一二号标题不画线（会读成作业本横线），
  改为页脚统一注明「本页含 AI 推断」。

---

## 2. 页面类型即"章节契约"

| page_type | 内容 | 生成条件 |
|---|---|---|
| `cover` | 标题、副标题、日期区间、主视觉照片、地点名 | 必有 |
| `overview` | 天数/照片数/地点数、`lede`、章节列表 | 必有 |
| `route` | 行程：按时间排的竖线 + 节点（**不依赖坐标**） | 有 ≥3 段事件时总是生成 |
| `map` | 地理位置概览（需要真实坐标） | 仅当 ≥3 个可靠 GPS 点时（v1 未实现） |
| `day_opening` | 第 N 天 + 日期 + 章节标题 + 全幅照片 | 每个有天数的 Day |
| `event_spread` | 事件标题 + 正文 + 1–4 张照片 + 图注（1–3 页） | 每个入选事件 |
| `closing` | 结束语 + 可选回望照片 | 必有 |

页数动态决定（PRD §8.2）：`4 + 天数 + Σ(每事件页数)`，每事件页数由代表图数量决定（2 张→1 页，4 张→2 页）。总页数上限 60，超出时按事件置信度与画质裁掉尾部事件（并记录原因）。

---

## 3. 两套模板（v1）

| template_id | 气质 | 版式特征 |
|---|---|---|
| `editorial-serif` | 旅行文学杂志 | 大留白、衬线标题、单栏长文、图片满版出血，页码居中 |
| `grid-modern` | 现代影像集 | 网格系统、无衬线粗标题、图片拼贴（`2+1`/`mosaic`）、页码右下 |

两套共用 Block 渲染器，差异只在 `theme` token（字体族/字号阶梯/间距/颜色/图片圆角/网格列数）与页面骨架组件。新增模板 = 新增 theme + 骨架，**不新增数据结构**（PRD §8.1）。

主题 token 也落库（`magazine_documents.theme`），保证历史作品重绘一致。

---

## 4. 网页预览与 PDF 的一致性

```
/magazine/[docId]          → 交互预览（翻页/滚动），读取公开投影
/magazine/[docId]/print    → 打印视图，HMAC 保护，仅 worker 访问
```

- 两者渲染**同一批组件**（`components/magazine/Page.tsx`），差别仅外层容器 CSS 与是否禁动画。
- 打印视图：`@page { size: A4; margin: 0 }`，每个 `.page` 固定 `width:210mm; height:297mm; break-after: page; overflow:hidden`。
  **不做内容流式分页**——内容溢出属于 compose 阶段的错误，用校验器拦住：编译时估算每页文本高度与图片槽位面积，超限则降字号一级或拆页。
- PDF 生成：

```python
page.pdf(path=..., prefer_css_page_size=True, print_background=True, format='A4')
```

- 生成后校验：`pypdf` 读页数，必须等于 `magazine_documents.page_count`；不相等判失败（宁可报错，也不交付错版）。这条已经接到门禁 G4 上。

> **实现备注（为什么最终没用 `page.pdf()`）**：固定高度页面交给 Chrome 分页时，内容恰好等于页高、或图注多出 14px，
> 都会让 23 页变成 31 页，而且是**静默**的（版面被裁一半，页数只多不少）。试过 296mm/290mm 高度、
> `break-inside: avoid`、逐页打印再合并，仍有 8 页会翻倍。
> 最终改为：逐页 `element.screenshot()`（deviceScaleFactor=2）→ Pillow 合成 PDF，页数严格等于页面数。
> 代价是 PDF 文字不可选中/搜索。**阶段 4 收尾时换成自托管 Chromium + 矢量打印**，并用同样的页数校验兜底。
- 产物写 `render_artifacts(kind='pdf')`，记录 `bytes` 与 `sha256`，下载走短期签名 URL。
- 字体：捆绑开源字体（如 Noto Serif SC / Noto Sans SC 子集），不依赖系统字体，避免 PDF 缺字。
- 中文字体子集化：`pyftsubset` 按实际用字裁剪，单文件从 ~10MB 降到 ~300KB，PDF 体积与加载时间显著下降。

---

## 5. 分享

### 5.1 权限模型

```
POST   /api/magazines/{id}/share  -> {url, token}   主动创建，默认无过期
DELETE /api/share/{id}            -> 立即吊销 (revoked_at)
```

- token：32 字节随机，**只存 hash**，不可枚举。
- 分享页 `robots: noindex, nofollow`；不做发现、不做列表、不做「同款推荐」。
- 分享页只读 `public_projection`：字段白名单构造，**排除**原始文件名、EXIF、经纬度、原始文件 key、`embedding`、成本数据。

### 5.2 公开投影内容

| 允许 | 禁止 |
|---|---|
| 标题、日期区间、天数 | 经纬度、相机型号 |
| 排版文字、图注 | 原始文件名、文件哈希 |
| `thumb_1024/2048` 派生图 | 原图直链 |
| 归一化地图坐标（可选开关，默认关） | 精确 GPS 点 |
| 事件城市级地点名 | 用户邮箱、账号 id |

照片 URL 走 `/{shareToken}/a/{assetId}?s={sig}` 短期签名（15 分钟），且只映射到派生图 key；即使被猜测 assetId，也拿不到原图。

### 5.3 打开次数

`share_links.view_count` 只做计数（不存 IP、不存 UA），够用且不收集个人信息。

---

## 6. 删除

`TripDeletionService` 是唯一入口，事务化执行：

1. 收集 trip 下所有 `storage_objects.key`（original + derived）；
2. 删除 DB 行（trip 子表级联；`storage_objects` 递减 `ref_count`）；
3. 仅对 `ref_count` 归零的 key 物理删除；
4. 清理 `render_artifacts` 与分享链接；
5. 写一条审计日志（谁、何时、删了哪个 trip、多少对象）。

缺失任一步即视为失败并回滚——**不允许「DB 删了但文件还在」或反之**（PRD §10.6）。

---

## 7. 测试清单（阶段四）

| 用例 | 断言 |
|---|---|
| 同一 doc 渲染 web 与 print | 页数一致、每页 Block 序列一致 |
| PDF 生成 | 页数 == page_count，`pdfinfo` 可读，首页含旅行标题 |
| 内容溢出 | 编译期被拦截，不出现在 PDF |
| 分享页 | 响应体 grep 不到 `latitude|longitude|file_hash`；原图 key 不可达 |
| 吊销 | 吊销后 403，且不泄露 doc 是否存在 |
| 删除 trip | 对象存储目录清空（除被其他 trip 引用的共享对象），DB 无残留行 |
| 无 GPS 旅行 | 不生成 map 页，页面总数仍正确 |
| 结束页 | 无事件（素材过少）时仍能出 4 页最小杂志，不崩 |
