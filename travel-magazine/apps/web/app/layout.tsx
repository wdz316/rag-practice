import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Travel Story · AI 旅行杂志",
  description: "上传旅行照片，自动整理时间线、挑选照片、写出一份可保存与分享的旅行杂志。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
