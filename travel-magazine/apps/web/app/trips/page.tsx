"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Shell } from "@/components/shell";
import { api, ApiError, Trip } from "@/lib/api";

function rangeLabel(trip: Trip): string {
  const { start_date, end_date } = trip.summary;
  if (!start_date) return "等待素材";
  if (!end_date || start_date === end_date) return start_date;
  return `${start_date} — ${end_date}`;
}

export default function TripsPage() {
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      setTrips(await api.trips());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        window.location.href = "/login";
        return;
      }
      setError("无法读取旅行列表，请确认后端已启动");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const trip = await api.createTrip(title.trim(), "Asia/Tokyo");
      window.location.href = `/trips/${trip.id}`;
    } catch {
      setError("创建失败，请稍后重试");
      setBusy(false);
    }
  }

  return (
    <Shell>
      <p className="kicker">工作台</p>
      <h1 className="display" style={{ fontSize: 40 }}>
        我的旅行
      </h1>
      <p className="lede" style={{ marginBottom: 26 }}>
        一趟旅行一个项目。上传素材后系统会自动整理，你不需要先分类或挑选照片。
      </p>

      <form className="row" onSubmit={create} style={{ marginBottom: 30 }}>
        <input
          type="text"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="给这趟旅行起个名字，例如：京都三日"
          style={{ maxWidth: 360 }}
          aria-label="旅行名称"
        />
        <button type="submit" disabled={busy || !title.trim()}>
          {busy ? "创建中…" : "新建旅行"}
        </button>
      </form>

      {error ? <div className="error" style={{ marginBottom: 18 }}>{error}</div> : null}

      {trips === null ? (
        <p className="dim">载入中…</p>
      ) : trips.length === 0 ? (
        <div className="card">
          <p style={{ margin: 0 }}>还没有旅行项目。上面输入名称即可创建第一个。</p>
        </div>
      ) : (
        <div className="trip-list">
          {trips.map((trip) => (
            <Link key={trip.id} href={`/trips/${trip.id}`} className="trip-row">
              <div>
                <div style={{ fontFamily: "var(--serif)", fontSize: 20 }}>{trip.title}</div>
                <div className="meta">
                  {rangeLabel(trip)} · {trip.summary.days} 天 · {trip.summary.images} 张照片
                  {trip.summary.videos > 0 ? ` · ${trip.summary.videos} 个视频` : ""}
                </div>
              </div>
              <div className="row" style={{ gap: 8 }}>
                {trip.summary.processing > 0 ? (
                  <span className="badge warn">处理中 {trip.summary.processing}</span>
                ) : null}
                {trip.summary.failed > 0 ? (
                  <span className="badge fail">失败 {trip.summary.failed}</span>
                ) : null}
                <span className="badge">{trip.summary.assets} 素材</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </Shell>
  );
}
