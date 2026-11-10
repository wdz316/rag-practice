"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, User } from "@/lib/api";

export function TopBar() {
  const [user, setUser] = useState<User | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    api
      .me()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setChecked(true));
  }, []);

  async function signOut() {
    try {
      await api.logout();
    } finally {
      window.location.href = "/login";
    }
  }

  return (
    <header className="topbar">
      <Link href="/trips" className="brand">
        Travel <span>Story</span>
      </Link>
      <nav>
        <Link href="/trips">我的旅行</Link>
        {checked && user ? (
          <>
            <span className="dim">{user.display_name ?? user.email}</span>
            <button className="link" onClick={signOut}>
              退出
            </button>
          </>
        ) : (
          <Link href="/login">登录</Link>
        )}
      </nav>
    </header>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <TopBar />
      <main style={{ paddingTop: 34 }}>{children}</main>
      <footer className="footer">
        <span>Travel Story · MVP 阶段 0</span>
        <span className="mono">AI_PROVIDER=mock · 零付费</span>
      </footer>
    </div>
  );
}
