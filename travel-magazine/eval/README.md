# eval —— 真实素材评测

PRD §13 要求用 20 组真实旅行素材做验收。真实素材由用户提供，本目录只放**清单**与**运行结果**，不放素材本身。

## 1. 目录约定

```
eval/
├─ README.md
├─ manifest.json          # 你填：20 组素材的路径与人工标注
├─ runs/                  # 评测输出（gitignore）
└─ fixtures/              # 合成素材（gitignore，脚本生成）
```

真实素材建议放在仓库外（如 `D:\trips\kyoto`），用绝对路径登记，避免把私人照片提交进 Git。

## 2. manifest.json 格式

```json
{
  "trips": [
    {
      "id": "trip-01-kyoto",
      "category": "multi_day",
      "source_dir": "D:/trips/kyoto-3days",
      "timezone": "Asia/Tokyo",
      "notes": "相机与手机混拍，部分照片从微信导出无 EXIF",
      "ground_truth": {
        "day_count": 3,
        "event_count": 12,
        "duplicate_files": 5,
        "no_time_files": 37,
        "no_gps_files": 210,
        "events": [
          { "title": "抵达京都", "asset_glob": ["day1/IMG_0001*", "day1/IMG_0002*"] }
        ]
      }
    }
  ]
}
```

`category` 取 PRD §13 的四类：`short_trip` / `multi_day` / `large_set` / `mixed_media`，每类 5 组。

`ground_truth.events[].asset_glob` 用于计算事件聚类的 B-cubed 指标（阶段 2）；只做阶段 1 验收时可以先留空数组。

## 3. 怎么跑

阶段 0 目前只做素材层验收（数量、去重、时间/地点识别、画质、耗时）：

```
# 1) 起服务
npm run dev:api      # 终端 1
npm run dev:worker   # 终端 2

# 2) 用真实素材跑一遍（先填好 manifest.json）
services/.venv/Scripts/python scripts/eval_trip.py --trip trip-01-kyoto
```

`scripts/eval_trip.py` 会输出 PRD §13 要求的那张表的一行：素材数、重复数、相似组数、事件数、
时间/地点识别准确率、代表图（人工）、故事质量（人工）、单次成本、耗时。

## 4. 合成素材

```
npm run fixtures      # 生成 eval/fixtures/kyoto3d
```

合成素材带真实 EXIF/GPS，覆盖：三日行程、完全重复、相似但不同地点、模糊照片、无 EXIF 截图、视频。
它只用于回归测试，不替代真实素材验收。
