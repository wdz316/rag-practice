"use client";

import Link from "next/link";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";

export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") {
        await api.login(email.trim(), password);
      } else {
        await api.register(email.trim(), password);
      }
      window.location.href = "/trips";
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "无法连接后端，请确认 8000 端口已启动");
      setBusy(false);
    }
  }

  return (
    <div className="center-page">
      <div className="auth-card">
        <Link href="/" className="brand">
          Travel <span>Story</span>
        </Link>
        <h2 style={{ marginTop: 22, marginBottom: 6 }}>
          {mode === "login" ? "回到你的旅行" : "开始一册旅行杂志"}
        </h2>
        <p className="dim" style={{ marginTop: 0, fontSize: 13 }}>
          账号只用于隔离你的旅行数据。原始照片默认私有。
        </p>

        <div className="tabs">
          <button
            type="button"
            className={mode === "login" ? "active" : ""}
            onClick={() => {
              setMode("login");
              setError(null);
            }}
          >
            登录
          </button>
          <button
            type="button"
            className={mode === "register" ? "active" : ""}
            onClick={() => {
              setMode("register");
              setError(null);
            }}
          >
            注册
          </button>
        </div>

        <form className="stack" onSubmit={submit}>
          <label className="field">
            邮箱
            <input
              type="email"
              value={email}
              autoComplete="email"
              required
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
            />
          </label>
          <label className="field">
            密码（至少 8 位）
            <input
              type="password"
              value={password}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={8}
              required
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
            />
          </label>
          {error ? <div className="error">{error}</div> : null}
          <button type="submit" disabled={busy}>
            {busy ? "处理中…" : mode === "login" ? "登录" : "注册并进入"}
          </button>
        </form>

        <p className="dim" style={{ fontSize: 12, marginTop: 18 }}>
          阶段 0 仅支持邮箱密码登录，未接入第三方登录与找回密码。
        </p>
      </div>
    </div>
  );
}
