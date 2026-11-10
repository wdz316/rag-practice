"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Shell } from "@/components/shell";
import {
  ACCEPTED,
  api,
  ApiError,
  Asset,
  Summary,
  thumbUrl,
  Trip,
  uploadAsset,
} from "@/lib/api";

type UploadItem = { name: string; ratio: number; state: "uploading" | "done" | "error"; message?: string };

function sourceLabel(asset: Asset): string {
  if (!asset.captured_local) return "时间未知";
  return asset.captured_local.replace("T", " ");
}

export default function TripPage() {
  const params = useParams<{ tripId: string }>();
  const tripId = params.tripId;

  const [trip, setTrip] = useState<Trip | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [detail, list] = await Promise.all([api.trip(tripId), api.assets(tripId)]);
      setTrip(detail);
      setSummary(list.summary);
      setAssets(list.items);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (err instanceof ApiError && err.status === 404) {
        setError("这趟旅行不存在，或不属于当前账号。");
        return;
      }
      setError("无法读取旅行数据，请确认后端已启动。");
    }
  }, [tripId]);

  useEffect(() => {
    void load();
  }, [load]);

  // 有素材还在处理时轮询，处理完自动停
  useEffect(() => {
    if (!summary || summary.processing === 0) return;
    const timer = setInterval(() => {
      void load();
    }, 2500);
    return () => clearInterval(timer);
  }, [summary, load]);

  async function handleFiles(files: File[]) {
    if (files.length === 0) return;
    setBusy(true);
    setError(null);
    setUploads(files.map((file) => ({ name: file.name, ratio: 0, state: "uploading" })));
    let failures = 0;

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      try {
        await uploadAsset(tripId, file, (ratio) => {
          setUploads((current) =>
            current.map((item, position) => (position === index ? { ...item, ratio } : item)),
          );
        });
        setUploads((current) =>
          current.map((item, position) =>
            position === index ? { ...item, ratio: 1, state: "done" } : item,
          ),
        );
      } catch (err) {
        failures += 1;
        const message = err instanceof ApiError ? err.message : "上传失败";
        setUploads((current) =>
          current.map((item, position) =>
            position === index ? { ...item, state: "error", message } : item,
          ),
        );
      }
    }

    setBusy(false);
    if (failures > 0) {
      setError(`${failures} 个文件上传失败，其余已进入处理队列。`);
    } else {
      // 全部成功时收起进度条，把版面让给素材网格
      setTimeout(() => setUploads([]), 2500);
    }
    await load();
  }

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    setDragging(false);
    void handleFiles(Array.from(event.dataTransfer.files));
  }

  const s = summary;
  const cards: { value: string | number; label: string }[] = [
    { value: s?.images ?? 0, label: "照片" },
    { value: s?.videos ?? 0, label: "视频" },
    { value: s?.days ?? 0, label: "天数" },
    { value: s?.duplicate_groups ?? 0, label: "重复组" },
    { value: s?.no_time ?? 0, label: "无时间" },
    { value: s?.no_gps ?? 0, label: "无 GPS" },
    { value: s?.processing ?? 0, label: "待处理" },
  ];

  return (
    <Shell>
      <p className="kicker">旅行项目</p>
      <h1 className="display" style={{ fontSize: 38, marginBottom: 8 }}>
        {trip?.title ?? "载入中…"}
      </h1>
      <p className="dim" style={{ marginTop: 0, fontSize: 13 }}>
        {trip?.summary.start_date
          ? `${trip.summary.start_date} → ${trip.summary.end_date ?? trip.summary.start_date} · ${trip.summary.days} 天`
          : "上传素材后自动识别日期"}
        {trip?.timezone ? ` · ${trip.timezone}` : " · 时区未设置"}
      </p>

      {error ? (
        <div className="error" style={{ marginBottom: 18 }} role="alert">
          {error}
        </div>
      ) : null}

      <div
        className={`drop ${dragging ? "over" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <p style={{ margin: "0 0 12px", fontFamily: "var(--serif)", fontSize: 18 }}>
          把照片和视频拖到这里
        </p>
        <p className="dim" style={{ margin: "0 0 16px", fontSize: 13 }}>
          支持 JPG / PNG / WEBP / HEIC / MP4 / MOV。原始文件不会被修改或删除。
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPTED}
          style={{ display: "none" }}
          onChange={(event) => {
            void handleFiles(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
        <button onClick={() => inputRef.current?.click()} disabled={busy}>
          {busy ? "上传中…" : "选择文件"}
        </button>
      </div>

      {uploads.length > 0 ? (
        <div className="uploads">
          {uploads.map((item, index) => (
            <div key={`${item.name}-${index}`}>
              <div className="row" style={{ justifyContent: "space-between", gap: 12 }}>
                <span className="mono">
                  {item.state === "error" ? "✕" : item.state === "done" ? "✓" : "↑"} {item.name}
                </span>
                <span className="dim mono">
                  {item.state === "error" ? item.message : `${Math.round(item.ratio * 100)}%`}
                </span>
              </div>
              <div className="bar">
                <span
                  style={{
                    width: `${Math.round(item.ratio * 100)}%`,
                    background: item.state === "error" ? "var(--danger)" : "var(--accent)",
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <hr className="rule" />

      <div className="row" style={{ justifyContent: "space-between", marginBottom: 22 }}>
        <div>
          <div className="kicker" style={{ marginBottom: 4 }}>
            下一步
          </div>
          <div style={{ fontFamily: "var(--serif)", fontSize: 19 }}>
            素材整理好了，排成一本杂志看看
          </div>
        </div>
        <button
          disabled={generating || (s?.images ?? 0) === 0}
          onClick={async () => {
            setGenerating(true);
            setError(null);
            try {
              const result = await api.generate(tripId);
              window.location.href = `/magazine/${result.document_id}`;
            } catch {
              setError("生成失败：先确认有素材，并且后端已启动。");
              setGenerating(false);
            }
          }}
        >
          {generating ? "排版中…" : "生成杂志"}
        </button>
      </div>

      <div className="stats" style={{ marginBottom: 26 }}>
        {cards.map((card) => (
          <div className="stat" key={card.label}>
            <div className="value">{card.value}</div>
            <div className="label">{card.label}</div>
          </div>
        ))}
      </div>

      {s && s.processing > 0 ? (
        <div className="notice" style={{ marginBottom: 18 }}>
          还有 {s.processing} 个素材在处理中，页面会自动刷新。缩略图生成后即可预览。
        </div>
      ) : null}

      {assets.length === 0 ? (
        <div className="card">
          <p style={{ margin: 0 }} className="dim">
            还没有素材。先上传几张试试：系统会立刻读出拍摄时间、地点与画质。
          </p>
        </div>
      ) : (
        <div className="grid">
          {assets.map((asset) => {
            const thumb = thumbUrl(asset);
            const noTime = !asset.captured_local;
            return (
              <article className="asset" key={asset.id}>
                {thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="thumb" src={thumb} alt={asset.file_name} loading="lazy" />
                ) : (
                  <div className="thumb empty">
                    {asset.file_type === "video" ? "视频待处理" : "等待缩略图"}
                  </div>
                )}
                <div className="info">
                  <span className="time">{sourceLabel(asset)}</span>
                  <span className="row" style={{ gap: 6 }}>
                    {asset.is_primary ? null : <span className="badge">完全重复</span>}
                    {asset.similar_group_size >= 2 ? (
                      <span className="badge" title={`这 ${asset.similar_group_size} 张画面几乎一样，选图时会去重`}>
                        相似×{asset.similar_group_size}
                      </span>
                    ) : null}
                    {noTime ? <span className="badge warn">无时间</span> : null}
                    {asset.has_gps ? null : <span className="badge warn">无 GPS</span>}
                    {asset.status === "failed" ? <span className="badge fail">失败</span> : null}
                    {asset.quality_score !== null ? (
                      <span className="badge">画质 {asset.quality_score.toFixed(2)}</span>
                    ) : null}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="dim" style={{ fontSize: 12, marginTop: 26 }}>
        阶段 0 只做素材整理。事件聚类、AI 写作、杂志排版与 PDF 在后续阶段接入。
      </p>
    </Shell>
  );
}
