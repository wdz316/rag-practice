# RB-K8S-002 节点 NotReady 处置

| 项目 | 内容 |
|---|---|
| 文档编号 | RB-K8S-002 |
| 版本 | v2.4（2024-11-06 修订） |
| 所有人 | 平台组 |
| 适用范围 | k8s-prod-01、k8s-stg-01 |
| 关联文档 | KB-K8S-DEBUG-CLUSTER、RB-ETCD-001 |
| 密级 | 内部 |

## 1. 先确认是不是只有一台

```bash
kubectl get nodes -o wide
kubectl describe node <node> | sed -n '/Conditions/,/Events/p'
```

单节点 NotReady 通常是本机问题；三台以上同时 NotReady，先查控制面（转 RB-ETCD-001）与网络插件。

## 2. 按 Condition 分流

| Condition | 常见原因 | 首选动作 |
|---|---|---|
| Ready=False, MemoryPressure=True | 节点内存耗尽，kubelet 驱逐 | 摘流量、清理或扩容，不要直接重启 kubelet |
| Ready=False, DiskPressure=True | 镜像与日志占满 `/var/lib` | 清理未使用镜像，检查日志轮转 |
| Ready=False, PIDPressure=True | 进程泄漏 | 找到泄漏进程，按变更流程重启 |
| Ready=Unknown | kubelet 未上报 | SSH 上去看 kubelet 是否存活、证书是否过期 |

`Ready=Unknown` 且 `kubelet` 进程存在时，八成是证书过期：

```bash
journalctl -u kubelet -n 200 | grep -i 'certificate\|expired'
```

## 3. 容器运行时

1. `systemctl status containerd`，确认不是反复重启。
2. `crictl ps -a | grep -v Running` 看是否有大量 ExitCode 非 0 的容器。
3. 运行时无响应时，重启 containerd 比重启整机影响小；重启后等待 2 分钟再判断。

## 4. 恢复后的必做项

- 确认 Pod 已在其他节点重建，且副本数回到期望值。
- 检查该节点上的本地存储卷（local-path）是否有数据需要迁移。
- 在 incident 记录里写清楚根因；如果涉及内核或驱动，登记到 CMDB 的 `last_scan` 备注。

## 5. 不要做的事

- 不要在未摘流量的情况下 `reboot`，会造成 Pod 反复重建。
- 不要直接删除节点对象，先 `drain` 再删，否则 Volume 可能挂住。
- 不要把 `DiskPressure` 当成监控误报，磁盘满会连带 etcd 抖动。
