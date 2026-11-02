# RB-ETCD-001 etcd 写入延迟告警处置

| 项目 | 内容 |
|---|---|
| 文档编号 | RB-ETCD-001 |
| 版本 | v3.2（2025-01-14 修订） |
| 所有人 | 平台组 |
| 适用范围 | etcd-01、etcd-02、etcd-03；k8s-prod-01 控制面 |
| 关联变更 | CHG-2025-0117 磁盘扩容 |
| 密级 | 内部 |

## 1. 触发条件

以下任一告警持续 5 分钟即按本手册处置：

- `etcd_server_commit_duration_seconds` P99 > 25 ms
- `etcd_disk_wal_fsync_duration_seconds` P99 > 10 ms
- API Server 报 `etcdserver: request timed out`

只出现单次尖刺不需要拉群，先看是否与备份窗口重叠（每日 02:00–02:40）。

## 2. 五分钟分诊

按顺序执行，任一步命中就跳到对应处置段。

1. **看磁盘**：`df -h /var/lib/etcd`。使用率超过 80% 直接转第 3 节。
2. **看 fsync**：`etcdctl endpoint status --write-out=table`，对比三个节点的 `DB SIZE` 与 `RAFT TERM`。三节点不一致说明有节点掉队，转第 4 节。
3. **看网络**：`ping` 与 `etcdctl endpoint health` 检查 2380 端口。跨机房抖动会同时抬高 commit 与 fsync。
4. **看快照**：`ls -lh /var/lib/etcd/snap` 最近一次快照超过 24 小时未生成，说明 defrag 被卡住。

## 3. 磁盘使用率超过 80%

```bash
# 先在从节点执行，确认历史版本占比
etcdctl endpoint status --cluster -w table
# 单节点 defrag（不要并发）
etcdctl defrag --endpoint https://etcd-02:2379
```

defrag 期间该节点会短暂不可用，必须逐个执行并等待 follower 追上。若 defrag 后仍高于 80%，走 CHG 流程扩容，不要在告警当口改磁盘。

## 4. 节点掉队

1. 把掉队节点从负载均衡摘除，避免读请求打到落后节点。
2. 检查该节点 `dmesg` 是否有 I/O error；有则直接换盘。
3. 无硬件错误时，删除该成员的数据目录并从 leader 重新加入：

```bash
systemctl stop etcd
mv /var/lib/etcd /var/lib/etcd.bak.$(date +%s)
systemctl start etcd
```

重新加入后观察 10 分钟，`RAFT TERM` 与 leader 一致才算恢复。

## 5. 升级与通报

- P2 及以上：15 分钟内未恢复，升级到平台组值班经理，并在 #infra-incident 频道同步。
- 影响面涉及订单或结算：同时知会业务值班，按 POL-CHG-003 第 6 节走紧急变更。
- 恢复后 24 小时内补事件回顾，关联到对应 incident 记录。

## 6. 常见误判

- **夜间批量任务导致的尖刺**：看是否每天固定时间出现，是则调整备份窗口，不要改 etcd 参数。
- **监控采集频率过高**：`etcdctl` 轮询间隔小于 10 秒会自己制造延迟，先降频再判断。
- **把 follower 延迟当成集群故障**：单 follower 落后不影响写入，先确认 leader 健康。
