"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, ApiError, Magazine } from "@/lib/api";
import { Book } from "@/components/magazine/renderer";
import "./magazine.css";

export default function MagazinePageView() {
  const params = useParams<{ docId: string }>();
  const [magazine, setMagazine] = useState<Magazine | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .magazine(params.docId)
      .then(setMagazine)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          window.location.href = "/login";
          return;
        }
        setError("读不到这本杂志（可能已删除，或不属于当前账号）。");
      });
  }, [params.docId]);

  if (error) {
    return (
      <div className="center-page">
        <div className="card">{error}</div>
      </div>
    );
  }
  if (!magazine) {
    return <div className="center-page">排版中…</div>;
  }

  return (
    <div className="magazine-shell">
      <header className="magazine-bar">
        <Link href={`/trips/${magazine.trip_id}`} className="brand">
          Travel <span>Story</span>
        </Link>
        <span className="mono dim">
          {magazine.page_count} 页 · {magazine.template_id}
        </span>
      </header>
      <Book magazine={magazine} />
      <footer className="magazine-bar">
        <span className="dim">虚线下划线的文字为 AI 推断，其余为素材可验证的事实。</span>
      </footer>
    </div>
  );
}
