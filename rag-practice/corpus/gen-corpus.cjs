/**
 * 生成模拟企业知识库语料：ServiceNow 导出 CSV + manifest
 * 确定性：固定种子，重跑结果一致
 * 用法：node corpus/gen-corpus.cjs
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname);
const CSV = path.join(ROOT, 'csv');
const DOCS = path.join(ROOT, 'docs');
const IMGS = path.join(ROOT, 'images');

/* ---------- 确定性随机 ---------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20241102);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

/* ---------- CSV ---------- */
function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function writeCsv(file, header, rows) {
  const body = [header.join(',')]
    .concat(rows.map((r) => header.map((h) => csvCell(r[h])).join(',')))
    .join('\n');
  fs.writeFileSync(path.join(CSV, file), body + '\n', 'utf8');
  return rows.length;
}

/* ---------- CMDB ---------- */
const CIS = [
  ['k8s-prod-01', 'Kubernetes Cluster', 'prod', '平台组', '张伟', '主机房A', '10.20.3.10', 'Linux', 'Operational', 'etcd-01;etcd-02;etcd-03', 1],
  ['k8s-stg-01', 'Kubernetes Cluster', 'staging', '平台组', '李娜', '主机房A', '10.20.3.20', 'Linux', 'Operational', 'etcd-01', 3],
  ['etcd-01', 'Database Instance', 'prod', '平台组', '张伟', '主机房A', '10.20.3.11', 'Linux', 'Operational', '', 1],
  ['etcd-02', 'Database Instance', 'prod', '平台组', '张伟', '主机房A', '10.20.3.12', 'Linux', 'Operational', '', 1],
  ['etcd-03', 'Database Instance', 'prod', '平台组', '张伟', '主机房A', '10.20.3.13', 'Linux', 'Degraded', '', 1],
  ['ansible-ctl-01', 'Configuration Management', 'prod', '平台组', '王强', '主机房A', '10.20.4.5', 'Linux', 'Operational', '', 2],
  ['gitlab-01', 'Application Server', 'prod', '研发支持组', '陈晨', '主机房B', '10.20.5.20', 'Linux', 'Operational', 'k8s-prod-01', 2],
  ['nginx-edge-01', 'Load Balancer', 'prod', '网络组', '刘洋', 'DMZ', '10.20.1.10', 'Linux', 'Operational', 'nginx-edge-02', 1],
  ['nginx-edge-02', 'Load Balancer', 'prod', '网络组', '刘洋', 'DMZ', '10.20.1.11', 'Linux', 'Operational', 'nginx-edge-01', 1],
  ['prometheus-01', 'Monitoring', 'prod', '平台组', '赵敏', '主机房A', '10.20.6.8', 'Linux', 'Operational', 'k8s-prod-01', 2],
  ['nas-backup-01', 'Storage', 'prod', '基础设施组', '孙浩', '主机房B', '10.20.7.30', 'Linux', 'Operational', '', 2],
  ['sap-erp-prd', 'SAP Application', 'prod', 'ERP 运维组', '周涛', '主机房C', '10.30.2.15', 'Linux', 'Operational', 'sap-hana-01', 1],
  ['sap-hana-01', 'Database', 'prod', 'ERP 运维组', '周涛', '主机房C', '10.30.2.16', 'Linux', 'Operational', '', 1],
  ['snow-mid-01', 'ServiceNow MID Server', 'prod', 'ITSM 组', '吴静', '主机房A', '10.20.8.12', 'Windows', 'Operational', '', 2],
  ['vpn-gw-01', 'Network', 'prod', '网络组', '刘洋', 'DMZ', '10.20.1.1', '-', 'Operational', 'ad-dc-01', 1],
  ['ad-dc-01', 'Domain Controller', 'prod', '基础设施组', '孙浩', '主机房A', '10.20.9.10', 'Windows', 'Operational', 'ad-dc-02', 1],
  ['ad-dc-02', 'Domain Controller', 'prod', '基础设施组', '孙浩', '主机房A', '10.20.9.11', 'Windows', 'Operational', 'ad-dc-01', 1],
  ['exchange-01', 'Mail Server', 'prod', '基础设施组', '孙浩', '主机房B', '10.20.9.20', 'Windows', 'Operational', 'ad-dc-01', 2],
  ['oracle-ebs-01', 'Database', 'prod', 'ERP 运维组', '周涛', '主机房C', '10.30.2.20', 'Linux', 'Operational', '', 2],
];
const ciNames = CIS.map((c) => c[0]);

const cmdbRows = CIS.map((c) => ({
  name: c[0], sys_class_name: c[1], environment: c[2], owner_group: c[3], owner: c[4],
  location: c[5], ip_address: c[6], os: c[7], install_status: c[8],
  depends_on: c[9], criticality: c[10], last_scan: '2025-03-' + String(int(10, 28)).padStart(2, '0'),
}));

/* ---------- 事件模板 ---------- */
const PATTERNS = [
  { zh: 'Pod 反复重启 CrashLoopBackOff', en: 'Pod in CrashLoopBackOff after rollout',
    desc: '发布后 %CI% 上的 Pod 反复重启，kubectl get pods 显示 CrashLoopBackOff，业务接口 502。',
    cat: '应用', sub: '容器', grp: '平台组', ci: 'k8s-prod-01', kb: 'k8s-debug-running-pod', w: 8 },
  { zh: '节点 NotReady，Pod 未迁移', en: 'Node NotReady, pods not rescheduled',
    desc: '监控显示 %CI% 一台工作节点 NotReady 超过 10 分钟，部分 Pod 处于 Terminating。',
    cat: '基础设施', sub: '集群', grp: '平台组', ci: 'k8s-prod-01', kb: 'runbook-k8s-node-notready', w: 7 },
  { zh: 'etcd 写入延迟告警', en: 'etcd commit duration alert',
    desc: '%CI% 的 etcd_server_commit_duration P99 达 40ms，API Server 出现 request timed out。',
    cat: '基础设施', sub: '数据库', grp: '平台组', ci: 'etcd-02', kb: 'runbook-etcd-latency', w: 7 },
  { zh: 'etcd 节点磁盘使用率 85%', en: 'etcd disk usage above 85%',
    desc: '%CI% /var/lib/etcd 使用率 85%，需要 defrag 或扩容。',
    cat: '基础设施', sub: '容量', grp: '平台组', ci: 'etcd-03', kb: 'runbook-etcd-latency', w: 5 },
  { zh: 'Ansible 批量执行超时', en: 'Ansible playbook timeout on batch run',
    desc: '对 200 台主机执行 playbook，第 37 台起超时，forks 设为 20。',
    cat: '自动化', sub: '作业', grp: '平台组', ci: 'ansible-ctl-01', kb: 'ansible-playbooks-intro', w: 6 },
  { zh: 'Ansible sudo 提权失败', en: 'Ansible become fails with sudo password',
    desc: 'playbook 使用 become: yes 时提示 Missing sudo password，部分主机已改过 sudoers。',
    cat: '自动化', sub: '权限', grp: '平台组', ci: 'ansible-ctl-01', kb: 'ansible-handlers', w: 4 },
  { zh: 'GitLab 页面 502', en: 'GitLab returns 502',
    desc: '%CI% 打开仓库页面 502，容器日志显示 puma worker timeout。',
    cat: '应用', sub: 'Web', grp: '研发支持组', ci: 'gitlab-01', kb: '', w: 5 },
  { zh: '备份任务连续两晚失败', en: 'Backup job failed two nights in a row',
    desc: '%CI% 备份任务返回 exit 1，日志提示 no space left on device。',
    cat: '基础设施', sub: '备份', grp: '基础设施组', ci: 'nas-backup-01', kb: '', w: 5 },
  { zh: 'VPN 无法连接，认证失败', en: 'VPN authentication failure for multiple users',
    desc: '多个用户反馈 VPN 拨号失败，日志显示 RADIUS 超时，%CI% 与 AD 之间连接异常。',
    cat: '网络', sub: 'VPN', grp: '网络组', ci: 'vpn-gw-01', kb: '', w: 6 },
  { zh: 'AD 账号频繁锁定', en: 'AD account repeatedly locked out',
    desc: '用户账号每小时锁定一次，疑似有旧设备仍在使用过期密码。',
    cat: '账号', sub: 'AD', grp: '基础设施组', ci: 'ad-dc-01', kb: '', w: 4 },
  { zh: '无法向外部域发送邮件', en: 'Cannot send mail to external domains',
    desc: '%CI% 队列积压，外部域投递被拒，提示 550 relay denied。',
    cat: '应用', sub: '邮件', grp: '基础设施组', ci: 'exchange-01', kb: '', w: 4 },
  { zh: 'SAP 传输请求卡在导入', en: 'SAP transport stuck during import',
    desc: '传输请求在 %CI% 导入阶段卡住超过 2 小时，SM50 显示后台进程占用。',
    cat: 'ERP', sub: '传输', grp: 'ERP 运维组', ci: 'sap-erp-prd', kb: '', w: 5 },
  { zh: 'SAP HANA 内存告警', en: 'SAP HANA memory alert',
    desc: '%CI% 内存使用率 92%，业务查询变慢，需确认是否可扩容。',
    cat: 'ERP', sub: '数据库', grp: 'ERP 运维组', ci: 'sap-hana-01', kb: '', w: 4 },
  { zh: 'ServiceNow MID Server 离线', en: 'ServiceNow MID Server offline',
    desc: '%CI% 状态 Down，导致发现与集成任务全部失败。',
    cat: 'ITSM', sub: '集成', grp: 'ITSM 组', ci: 'snow-mid-01', kb: 'policy-change-management', w: 3 },
  { zh: '监控告警风暴', en: 'Alert storm from monitoring stack',
    desc: '%CI% 短时间内发出 300+ 条重复告警，值班手机被打爆。',
    cat: '监控', sub: '告警', grp: '平台组', ci: 'prometheus-01', kb: '', w: 3 },
  { zh: '证书 7 天后过期', en: 'TLS certificate expires in 7 days',
    desc: '%CI% 上对外证书剩余 7 天，需走变更流程更换。',
    cat: '安全', sub: '证书', grp: '网络组', ci: 'nginx-edge-01', kb: 'policy-change-management', w: 4 },
  { zh: '磁盘 inode 耗尽', en: 'Disk inodes exhausted',
    desc: '%CI% inode 使用率 100%，无法创建新文件，日志写入失败。',
    cat: '基础设施', sub: '容量', grp: '平台组', ci: 'k8s-prod-01', kb: 'runbook-k8s-node-notready', w: 3 },
  { zh: '负载均衡 5xx 升高', en: 'Elevated 5xx on load balancer',
    desc: '%CI% 5xx 比例从 0.2% 升到 6%，后端节点健康检查间歇失败。',
    cat: '网络', sub: '负载均衡', grp: '网络组', ci: 'nginx-edge-02', kb: '', w: 4 },
  { zh: 'EBS 表单打开超时', en: 'Oracle EBS form times out',
    desc: '%CI% 采购模块表单打开超过 60 秒，AWR 显示大量 db file sequential read。',
    cat: 'ERP', sub: '性能', grp: 'ERP 运维组', ci: 'oracle-ebs-01', kb: '', w: 3 },
  { zh: 'Pod 无法调度，资源不足', en: 'Pods pending due to insufficient resources',
    desc: '%CI% 新副本一直 Pending，describe 显示 0/12 nodes available: insufficient cpu。',
    cat: '应用', sub: '容器', grp: '平台组', ci: 'k8s-stg-01', kb: 'k8s-debug-cluster', w: 3 },
];

const CALLERS = ['李强', '王芳', '张敏', '刘杰', '陈静', '杨帆', '赵磊', '黄丽', '周鹏', '吴倩'];
const ASSIGNEES = { 平台组: ['张伟', '李娜', '赵敏'], 网络组: ['刘洋', '郑凯'], 基础设施组: ['孙浩', '马超'], '研发支持组': ['陈晨'], 'ERP 运维组': ['周涛', '许静'], 'ITSM 组': ['吴静'] };

function ts(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function addMin(d, m) { return new Date(d.getTime() + m * 60000); }

/* ---------- 事件 ---------- */
const incidents = [];
const START_MS = new Date('2024-06-03T08:30:00').getTime();
const SPAN_DAYS = 300;
let idx = 0;
const N = 124;
for (let i = 0; i < N; i++) {
  const p = PATTERNS[i % PATTERNS.length];
  const en = rnd() < 0.32;
  const day = (i * SPAN_DAYS) / N + rnd() * 2.5;
  const opened = new Date(START_MS + day * 86400000 + int(7, 21) * 3600000 + int(0, 59) * 60000);
  const prio = pick([1, 2, 2, 3, 3, 3, 4, 4, 4, 4]);
  const resolveMin = prio === 1 ? int(30, 180) : prio === 2 ? int(60, 480) : int(120, 2880);
  const closed = rnd() < 0.86;
  const resolved = closed ? addMin(opened, resolveMin) : null;
  const group = p.grp;
  idx += 1;
  const row = {
    number: 'INC' + String(100230 + idx).padStart(7, '0'),
    opened_at: ts(opened),
    caller_id: pick(CALLERS),
    short_description: en ? p.en : p.zh,
    description: (en ? p.desc.replace('%CI%', p.ci).replace(/[\u4e00-\u9fff]+/g, (m) => m) : p.desc.replace('%CI%', p.ci)),
    category: p.cat,
    subcategory: p.sub,
    assignment_group: group,
    assigned_to: pick(ASSIGNEES[group]),
    cmdb_ci: p.ci,
    priority: prio,
    urgency: prio <= 2 ? 2 : 3,
    impact: prio === 1 ? 1 : 2,
    state: closed ? 'Closed' : pick(['In Progress', 'On Hold', 'New']),
    resolved_at: resolved ? ts(resolved) : '',
    close_code: closed ? pick(['Solved (Permanently)', 'Solved (Work Around)', 'Solved (Permanently)']) : '',
    close_notes: closed ? pick(['已按 runbook 处置，观察 30 分钟无复现。', '重启后恢复，根因待查。', '扩容后恢复，已登记容量需求。', '按变更回滚，业务恢复。']) : '',
    kb_ref: p.kb,
    parent: '',
    caused_by_change: '',
  };
  incidents.push(row);
}

/* ---------- 注入真实数据里常见的质量问题 ---------- */
// 1) 已关闭但没写 close_notes
for (let k = 0; k < 7; k++) incidents[int(0, N - 1)].close_notes = '';
// 2) 描述为空
for (let k = 0; k < 3; k++) incidents[int(0, N - 1)].description = '';
// 3) 引用已下线的 CI（CMDB 里没有）
['INC' + String(100230 + 12).padStart(7, '0'), 'INC' + String(100230 + 91).padStart(7, '0')].forEach((n) => {
  const r = incidents.find((x) => x.number === n);
  if (r) r.cmdb_ci = 'k8s-prod-02';
});
// 4) 重复单：复制一条，改单号与时间
const dupSrc = incidents[17];
incidents.push({ ...dupSrc, number: 'INC' + String(100230 + N + 1).padStart(7, '0'), opened_at: ts(addMin(new Date(dupSrc.opened_at.replace(' ', 'T')), 95)) });
// 5) 解决时间早于开单时间
const bad = incidents[40];
bad.resolved_at = ts(addMin(new Date(bad.opened_at.replace(' ', 'T')), -30));
// 6) 部分单挂到父单
for (let k = 0; k < 8; k++) {
  const child = incidents[int(0, N - 1)];
  if (child.parent === '') child.parent = incidents[int(0, N - 1)].number;
}
// 7) 引用了已下架的知识库条目
incidents[int(0, N - 1)].kb_ref = 'kb-legacy-network-faq';
// 8) 一条关闭单的关闭码为空
incidents[int(0, N - 1)].close_code = '';

/* ---------- 变更 ---------- */
const CHG_TYPES = ['Standard', 'Standard', 'Normal', 'Normal', 'Emergency'];
const CHG_DESC = [
  ['etcd 节点磁盘扩容', 'k8s-prod-01', '按 RB-ETCD-001 扩容后 defrag', '中'],
  ['Kubernetes 控制面补丁升级', 'k8s-prod-01', '逐节点 drain 后升级，异常则回滚快照', '高'],
  ['Ansible 控制节点升级', 'ansible-ctl-01', '保留旧版本目录，切换软链回滚', '低'],
  ['GitLab 版本升级', 'gitlab-01', '数据库快照回滚', '高'],
  ['负载均衡证书更换', 'nginx-edge-01', '保留旧证书文件，配置回切', '中'],
  ['SAP HANA 内存参数调整', 'sap-hana-01', '参数文件备份，重启生效', '高'],
  ['备份窗口调整', 'nas-backup-01', '改回原 crontab', '低'],
  ['ServiceNow MID Server 重装', 'snow-mid-01', '保留原目录，停服回滚', '中'],
  ['AD 域控补丁', 'ad-dc-01', '快照回滚', '高'],
  ['监控采集频率下调', 'prometheus-01', '恢复原 scrape interval', '低'],
];
const changes = [];
for (let i = 0; i < 28; i++) {
  const d = CHG_DESC[i % CHG_DESC.length];
  const start = addMin(new Date('2024-07-02T20:00:00'), i * 9 * 1440 + int(0, 120));
  const type = pick(CHG_TYPES);
  const linked = rnd() < 0.45 ? pick(incidents).number : '';
  changes.push({
    number: 'CHG' + String(202400 + i + 1).padStart(7, '0'),
    type,
    state: pick(['Closed', 'Closed', 'Closed', 'Review', 'Scheduled']),
    start_date: ts(start),
    end_date: ts(addMin(start, int(45, 240))),
    cmdb_ci: d[1],
    requested_by: pick(CALLERS),
    assignment_group: '平台组',
    short_description: d[0],
    risk: d[3],
    backout_plan: d[2],
    incident_ref: linked,
  });
}
// 两条变更引用了已合并删除的工单
changes[6].incident_ref = 'INC0100999';
changes[19].incident_ref = 'INC0100888';

/* ---------- 写 CSV ---------- */
const nInc = writeCsv('incident.csv',
  ['number', 'opened_at', 'caller_id', 'short_description', 'description', 'category', 'subcategory', 'assignment_group', 'assigned_to', 'cmdb_ci', 'priority', 'urgency', 'impact', 'state', 'resolved_at', 'close_code', 'close_notes', 'kb_ref', 'parent', 'caused_by_change'],
  incidents);
const nCi = writeCsv('cmdb_ci.csv',
  ['name', 'sys_class_name', 'environment', 'owner_group', 'owner', 'location', 'ip_address', 'os', 'install_status', 'depends_on', 'criticality', 'last_scan'],
  cmdbRows);
const nChg = writeCsv('change_request.csv',
  ['number', 'type', 'state', 'start_date', 'end_date', 'cmdb_ci', 'requested_by', 'assignment_group', 'short_description', 'risk', 'backout_plan', 'incident_ref'],
  changes);

/* ---------- 文档元数据 + 关系提取 ---------- */
const cjk = (s) => (s.match(/[\u4e00-\u9fff]/g) || []).length;
function sha(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }
function pngSize(buf) {
  if (buf.slice(1, 4).toString() !== 'PNG') return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

const SOURCE = {
  k8s: { system: 'vendor-docs', origin: 'https://github.com/kubernetes/website', license: 'CC-BY-4.0' },
  ansible: { system: 'vendor-docs', origin: 'https://github.com/ansible/ansible-documentation', license: 'GPL-3.0' },
  internal: { system: 'wiki', origin: 'internal', license: 'internal' },
};

const docMeta = {
  'k8s-debug-cluster.md': ['en', 'k8s', '平台组', ['platform', 'infra']],
  'k8s-debug-application.md': ['en', 'k8s', '平台组', ['platform', 'infra']],
  'k8s-debug-running-pod.md': ['en', 'k8s', '平台组', ['platform', 'infra']],
  'k8s-pod-failure-reason.md': ['en', 'k8s', '平台组', ['platform', 'infra']],
  'k8s-architecture.md': ['en', 'k8s', '架构组', ['all']],
  'k8s-kubelet-config.md': ['en', 'k8s', '平台组', ['platform', 'infra']],
  'zh-k8s-debug-cluster.md': ['zh', 'k8s', '平台组', ['platform', 'infra']],
  'zh-k8s-debug-pod.md': ['zh', 'k8s', '平台组', ['platform', 'infra']],
  'zh-k8s-architecture.md': ['zh', 'k8s', '架构组', ['all']],
  'ansible-playbooks-intro.rst': ['en', 'ansible', '平台组', ['platform', 'infra']],
  'ansible-handlers.rst': ['en', 'ansible', '平台组', ['platform', 'infra']],
  'runbook-etcd-latency.md': ['zh', 'internal', '平台组', ['platform', 'infra']],
  'runbook-k8s-node-notready.md': ['zh', 'internal', '平台组', ['platform', 'infra']],
  'policy-change-management.md': ['zh', 'internal', 'IT 服务管理办公室', ['all']],
};

const documents = [];
for (const [file, [lang, src, owner, acl]] of Object.entries(docMeta)) {
  const p = path.join(DOCS, file);
  const text = fs.readFileSync(p, 'utf8');
  const id = file.replace(/\.(md|rst)$/, '');
  const mentions = ciNames.filter((c) => text.includes(c));
  const kbRefs = [...new Set((text.match(/KB-[A-Z0-9-]+/g) || []))];
  const rbRefs = [...new Set((text.match(/RB-[A-Z0-9-]+/g) || []))];
  documents.push({
    id, path: 'docs/' + file,
    type: file.endsWith('.rst') ? 'rst' : 'markdown',
    lang, source_system: SOURCE[src].system, origin_url: SOURCE[src].origin,
    license: SOURCE[src].license,
    owner, acl, synthetic: src === 'internal',
    bytes: Buffer.byteLength(text),
    sha256: sha(p),
    stats: {
      chars: text.length, cjk: cjk(text),
      headings: (text.match(/^#{1,6}\s/gm) || []).length,
      table_rows: (text.match(/^\|/gm) || []).length,
      code_blocks: (text.match(/^```/gm) || []).length / 2,
    },
    mentions_ci: mentions,
    references: [...kbRefs, ...rbRefs],
  });
}

const images = [];
for (const f of fs.readdirSync(IMGS)) {
  const p = path.join(IMGS, f);
  const buf = fs.readFileSync(p);
  const size = pngSize(buf);
  images.push({
    id: f.replace(/\.png$/, ''), path: 'images/' + f, type: 'image',
    mime: 'image/png', width: size && size.w, height: size && size.h,
    source_system: 'vendor-docs', origin_url: 'https://github.com/kubernetes/website',
    license: 'CC-BY-4.0', owner: '架构组', acl: ['all'], synthetic: false,
    bytes: buf.length, sha256: sha(p),
    caption: {
      'k8s-architecture.png': 'Kubernetes 集群架构：控制面与节点组件',
      'k8s-components.png': 'Kubernetes 组件关系图',
      'k8s-aggregation-auth.png': '聚合 API Server 的认证流程',
    }[f] || '',
  });
}

/* ---------- 数据质量检查 ---------- */
const incNums = new Set(incidents.map((r) => r.number));
const danglingCi = incidents.filter((r) => r.cmdb_ci && !ciNames.includes(r.cmdb_ci));
const danglingKb = incidents.filter((r) => r.kb_ref && !documents.some((d) => d.id === r.kb_ref));
const danglingParent = incidents.filter((r) => r.parent && !incNums.has(r.parent));
const danglingIncRef = changes.filter((c) => c.incident_ref && !incNums.has(c.incident_ref));
const dupKeys = {};
for (const r of incidents) {
  const k = r.short_description + '|' + r.cmdb_ci + '|' + r.opened_at.slice(0, 10);
  dupKeys[k] = (dupKeys[k] || 0) + 1;
}
const dupCount = Object.values(dupKeys).filter((v) => v > 1).length;
const missingClose = incidents.filter((r) => r.state === 'Closed' && !r.close_notes).length;
const missingDesc = incidents.filter((r) => !r.description).length;
const badResolved = incidents.filter((r) => r.resolved_at && r.resolved_at < r.opened_at).length;

const manifest = {
  corpus: 'corp-kb-demo',
  version: 1,
  generated_at: new Date().toISOString(),
  note: '模拟企业 IT 运维知识库。文档与图片来自公开仓库（CC-BY-4.0 / GPL-3.0），CSV 为按 ServiceNow 导出字段生成的合成数据，用于演示多源整合与关系构建。',
  sources: [
    { id: 'kubernetes-docs', kind: 'real', origin: 'https://github.com/kubernetes/website', license: 'CC-BY-4.0', usage: '中英文排障文档与架构图' },
    { id: 'ansible-docs', kind: 'real', origin: 'https://github.com/ansible/ansible-documentation', license: 'GPL-3.0', usage: 'playbook 与 handler 文档' },
    { id: 'internal-wiki', kind: 'synthetic', origin: 'internal', license: 'internal', usage: '内部 runbook 与变更制度，用于制造跨源引用' },
    { id: 'servicenow-export', kind: 'synthetic', origin: 'schema: ServiceNow incident/change_request/cmdb_ci', license: 'internal', usage: '工单、变更、CMDB 三张表' },
  ],
  documents, images,
  datasets: [
    { id: 'incident', path: 'csv/incident.csv', rows: nInc, synthetic: true, source_system: 'servicenow', encoding: 'utf-8', note: '无 BOM，Excel 直接打开可能中文乱码' },
    { id: 'cmdb_ci', path: 'csv/cmdb_ci.csv', rows: nCi, synthetic: true, source_system: 'servicenow', encoding: 'utf-8', note: '配置项主表' },
    { id: 'change_request', path: 'csv/change_request.csv', rows: nChg, synthetic: true, source_system: 'servicenow', encoding: 'utf-8', note: '变更单' },
  ],
  relations: [
    { from: 'incident.cmdb_ci', to: 'cmdb_ci.name', type: 'affected_ci', cardinality: 'N:1' },
    { from: 'incident.kb_ref', to: 'document.id', type: 'suggested_kb', cardinality: 'N:1' },
    { from: 'incident.parent', to: 'incident.number', type: 'child_of', cardinality: 'N:1' },
    { from: 'change_request.cmdb_ci', to: 'cmdb_ci.name', type: 'changed_ci', cardinality: 'N:1' },
    { from: 'change_request.incident_ref', to: 'incident.number', type: 'caused_incident', cardinality: 'N:1' },
    { from: 'cmdb_ci.depends_on', to: 'cmdb_ci.name', type: 'depends_on', cardinality: 'N:M' },
    { from: 'document.mentions_ci', to: 'cmdb_ci.name', type: 'mentions', cardinality: 'N:M' },
  ],
  quality_issues: {
    dangling_ci_refs: danglingCi.map((r) => ({ incident: r.number, ci: r.cmdb_ci })),
    dangling_kb_refs: danglingKb.map((r) => ({ incident: r.number, kb: r.kb_ref })),
    dangling_parent_refs: danglingParent.map((r) => ({ incident: r.number, parent: r.parent })),
    dangling_incident_refs: danglingIncRef.map((c) => ({ change: c.number, incident: c.incident_ref })),
    duplicate_incidents: dupCount,
    closed_without_notes: missingClose,
    missing_description: missingDesc,
    resolved_before_opened: badResolved,
  },
};

fs.writeFileSync(path.join(ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

console.log(JSON.stringify({
  incidents: nInc, cmdb: nCi, changes: nChg,
  documents: documents.length, images: images.length,
  docs_chars_total: documents.reduce((a, d) => a + d.stats.chars, 0),
  docs_cjk_total: documents.reduce((a, d) => a + d.stats.cjk, 0),
  quality: manifest.quality_issues,
}, null, 1));
