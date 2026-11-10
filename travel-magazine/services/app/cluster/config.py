"""聚类参数：唯一定义处。

PRD §5.3 明确要求阈值可配置、不得写死。因此：
- 全部默认值集中在本文件；
- 每次聚类把实际使用的配置快照写进 trips.cluster_config，历史作品可复现；
- 业务代码只能从 ClusterConfig 取值，门禁会 grep 禁止在 cluster/ 之外出现魔法阈值。
"""

from __future__ import annotations

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class ClusterConfig:
    version: int = 1

    # 时间（分钟）
    t_gap_full: float = 45.0
    t_gap_hard: float = 240.0
    t_visual_min: float = 15.0
    t_merge_min: float = 12.0

    # 距离（米）
    d_move_full: float = 800.0
    d_hard: float = 5000.0
    d_cluster_m: float = 300.0
    k_min: int = 3

    # 视觉
    phash_threshold: int = 8
    similar_scope: str = "day"  # day | trip

    # 四信号权重
    w_t: float = 0.40
    w_g: float = 0.30
    w_v: float = 0.20
    w_s: float = 0.10

    # 切分与后处理
    cut_threshold: float = 0.55
    g_cap: float = 0.9
    max_event_hours: float = 4.0
    min_event_assets: int = 2
    conf_review_threshold: float = 0.60


DEFAULT_CLUSTER_CONFIG = ClusterConfig()


def default_config_dict() -> dict:
    return asdict(DEFAULT_CLUSTER_CONFIG)


def config_from_dict(data: dict | None) -> ClusterConfig:
    if not data:
        return DEFAULT_CLUSTER_CONFIG
    known = {field: data[field] for field in ClusterConfig.__dataclass_fields__ if field in data}
    return ClusterConfig(**known)
