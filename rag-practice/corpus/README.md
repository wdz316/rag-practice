# 模拟企业 IT 运维知识库（corp-kb-demo）

> 用于验证「多源文档 + 工单 + 资产 + 图片」能否整合进一个库，以及不同 RAG 路线在这批数据上的表现差异。
> **不含任何真实公司数据。** 文档与图片来自公开仓库，CSV 为合成数据。

## 1. 为什么是这批数据

一个真实的运维知识库不会只有一种东西。它至少有四类资产，且互相引用：

| 类型 | 这份语料里的对应物 | 它带来的问题 |
|---|---|---|
| 厂商文档（外部） | Kubernetes / Ansible 官方文档，中英双语 | 长、结构好、术语多，但没有内部系统名，无法靠字符串挂到资产上 |
| 内部 runbook | RB-ETCD-001、RB-K8S-002 | 短、步骤化、直接点名 CI，是工单最该命中却最难检索到的 |
| 制度 | POL-CHG-003 变更管理制度 | 条款可引用，问题常是"能不能做"而不是"怎么修" |
| 工单导出 | incident.csv（125 条） | 脏：空描述、无关闭说明、重复单、悬空引用 |
| 资产台账 | cmdb_ci.csv（19 条） | 是关系网的中心节点 |
| 变更单 | change_request.csv（28 条） | 与工单、资产双向引用 |
| 架构图 | 3 张 PNG | 文本层没有内容，纯文本检索一定漏 |

选这批的理由：**如果一套方案能在这里跑通，它就能在真实企业里跑通**——因为这里的坑（中英混排、外部文档挂不上内部资产、工单脏数据、图片无文本）都是真实存在的。

## 2. 目录

```
corpus/
├── manifest.json           # 文件清单、哈希、来源、许可、ACL、关系定义、数据质量问题
├── gen-corpus.cjs          # 确定性生成器（固定种子，重跑结果一致）
├── docs/                   # 14 份文档（11 份真实公开文档 + 3 份内部风格文档）
├── images/                 # 3 张架构图（PNG）
└── csv/                    # incident / cmdb_ci / change_request
```

## 3. 来源与许可

| 来源 | 类型 | 许可 | 用法 |
|---|---|---|---|
| [kubernetes/website](https://github.com/kubernetes/website) | 真实 | CC-BY-4.0 | 中英文排障文档、架构说明、架构图 |
| [ansible/ansible-documentation](https://github.com/ansible/ansible-documentation) | 真实 | GPL-3.0 | playbook / handler 文档（`.rst`，用来测非 Markdown 解析） |
| 内部 wiki（本仓库编写） | 合成 | 内部 | runbook 与变更制度，用来制造跨源引用 |
| ServiceNow 导出（本仓库生成） | 合成 | 内部 | 按 `incident` / `change_request` / `cmdb_ci` 字段生成 |

**为什么 CSV 是合成的**：4TU（BPI Challenge 2013 事件日志）与 Zenodo 在本机网络超时，Kaggle 需要登录，GitHub 上能拿到的 ITSM 数据集都没有明确许可证。与其用来源不明的数据，不如按公开字段定义生成——而且生成才能把"工单 → 资产 → 文档"的引用关系设计出来。

## 4. 数据模型

### incident.csv（125 行）

`number, opened_at, caller_id, short_description, description, category, subcategory, assignment_group, assigned_to, cmdb_ci, priority, urgency, impact, state, resolved_at, close_code, close_notes, kb_ref, parent, caused_by_change`

### cmdb_ci.csv（19 行）

`name, sys_class_name, environment, owner_group, owner, location, ip_address, os, install_status, depends_on, criticality, last_scan`

### change_request.csv（28 行）

`number, type, state, start_date, end_date, cmdb_ci, requested_by, assignment_group, short_description, risk, backout_plan, incident_ref`

### 关系（manifest.relations）

| 从 | 到 | 类型 | 基数 |
|---|---|---|---|
| `incident.cmdb_ci` | `cmdb_ci.name` | 受影响配置项 | N:1 |
| `incident.kb_ref` | `document.id` | 建议知识 | N:1 |
| `incident.parent` | `incident.number` | 子单 | N:1 |
| `change_request.cmdb_ci` | `cmdb_ci.name` | 变更对象 | N:1 |
| `change_request.incident_ref` | `incident.number` | 变更引发 | N:1 |
| `cmdb_ci.depends_on` | `cmdb_ci.name` | 依赖 | N:M |
| `document.mentions_ci` | `cmdb_ci.name` | 文档提及 | N:M |

**已经能看出的一个结论**：厂商文档的 `mentions_ci` 全是 0——K8s 官方文档不会写 `k8s-prod-01`。也就是说，**外部文档与内部资产的关联，字符串匹配建不出来**，必须靠标题映射、人工登记或 LLM 抽取。这一点直接决定了"要不要上图/关系路线"。

## 5. 故意注入的脏数据

真实导出不会干净。以下问题是刻意保留的，用来测管道的鲁棒性：

| 问题 | 数量 | 它会打坏什么 |
|---|---|---|
| 引用已下线的 CI（`k8s-prod-02`） | 2 | 关系表外键、资产页跳转 |
| 引用已删除的知识条目 | 1 | 知识推荐落空 |
| 变更单引用不存在的工单 | 2 | 变更→事件回链断裂 |
| 重复工单（同日同 CI 同描述） | 1 组 | 去重、评测集污染 |
| 已关闭但无关闭说明 | 6 | 答案生成缺依据 |
| 描述为空 | 3 | 向量化出空块 |
| 解决时间早于开单时间 | 2 | 时间过滤、SLA 统计 |
| 中英混排（标题英文、正文中文） | ~40 | 单语分词/嵌入模型效果下降 |
| CSV 无 BOM | — | Excel 直接打开中文乱码 |

这些问题都登记在 `manifest.quality_issues` 里，门禁会核对数量，避免"偷偷修好了"或"又多了没发现"。

## 6. 已知缺口

- **图片没有 OCR**：3 张 PNG 目前只有 caption，正文检索不到图里的文字。
- **没有邮件 / Teams 记录 / PPT / SAP 代码**：按计划下一批再加。
- **没有权限表**：ACL 写在 manifest 里（`all` / `platform` / `infra`），还没有"用户 → 可见范围"的映射。
- **没有增量字段**：没有 `updated_at`，重导只能全量。

## 7. 导入体检（源头遗漏 + 切分校验）

`corpus/audit.cjs` 把「磁盘 → 清单 → 统一记录 → 切块」四层逐级对账，产出 `corpus/import-report.json`，页面 `import.html` 直接读这份报告。

```bash
node corpus/audit.cjs        # 体检并写 import-report.json
```

四层口径：

| 层 | 查什么 | 判据 |
|---|---|---|
| 磁盘 vs 清单 | 漏导 / 丢失 / 格式不支持 | 语料目录里的内容文件必须全部登记；登记的必须存在 |
| 原文 vs 切块 | 块能否回查、顺序拼接是否逐字一致 | 每块去空白后必须能在正文里找到；按顺序拼接 == 正文去掉标题行 |
| 字符归因 | 被剥掉的字符是否有解释 | 残差 = 正文 − 标题 − 块字符，必须为 0；注释/shortcode/frontmatter 单列 |
| 字段 vs 文本 | 表列值有没有进可检索文本 | 值能在本表任一记录的文本里找到 → `text`，只在元数据 → `meta_only` |

当前结果：20 个文件（14 文档 / 3 图片 / 3 表）全部登记，318 个文档块 100% 可回查、拼接逐字一致、字符残差 0。已知缺口会作为 `findings` 上报，不静默丢弃：

- 3 张图片只有 caption 可检索（`needs_ocr`）；
- 4,138 个标题字符在 `heading_path` 里，不在块正文；
- 31,638 个字符在解析阶段被清掉，其中 26,106 是 Kubernetes 中文页 `<!-- -->` 里的英文原文（双语语料的内容缺口）；
- `incident` 的 `opened_at` / `caller_id` / `kb_ref` 等 5 列只在元数据，关键词检索命中不了。

体检结果是确定性的（同一输入 `content_hash` 不变），`verify/run.cjs` 会核对报告没有过期。

## 8. 重新生成

```bash
node corpus/gen-corpus.cjs
```

固定种子（`20241102`），重跑结果一致。**改了 `docs/` 或 `images/` 之后必须重跑**，否则 `verify/run.cjs` 的哈希校验会失败——这是有意的。
