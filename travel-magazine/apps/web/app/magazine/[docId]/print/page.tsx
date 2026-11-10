"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, Magazine } from "@/lib/api";
import { Book } from "@/components/magazine/renderer";
import "../magazine.css";

/** 打印视图：与网页预览共用同一套组件，只是去掉外壳，供 Playwright 打印 PDF。 */
export default function PrintView() {
  const params = useParams<{ docId: string }>();
  const [magazine, setMagazine] = useState<Magazine | null>(null);

  useEffect(() => {
    api.magazine(params.docId).then(setMagazine);
  }, [params.docId]);

  if (!magazine) return <div className="print-loading">…</div>;

  return (
    <div className="magazine-shell print-shell">
      <Book magazine={magazine} />
    </div>
  );
}
