import Link from "next/link";

export default function Home() {
  return (
    <div className="shell">
      <header className="topbar">
        <span className="brand">
          Travel <span>Story</span>
        </span>
        <nav>
          <Link href="/login">登录</Link>
          <Link href="/trips">工作台</Link>
        </nav>
      </header>

      <main style={{ paddingTop: 72 }}>
        <p className="kicker">AI 旅行杂志</p>
        <h1 className="display">
          你负责记录旅行，
          <br />
          我们负责把它讲出来。
        </h1>
        <p className="lede">
          上传旅行期间的照片和视频。系统自动读取拍摄时间与地点、去掉重复与雷同画面、
          把素材整理成一天一天的事件，再写成一册可以保存、下载和分享的旅行杂志。
        </p>

        <div className="row" style={{ marginTop: 32 }}>
          <Link href="/trips">
            <button>进入工作台</button>
          </Link>
          <Link href="/login">
            <button className="ghost">创建账号</button>
          </Link>
        </div>

        <hr className="rule" />

        <div className="stats">
          <div className="stat">
            <div className="value">不需要整理</div>
            <div className="label">上传前零准备</div>
          </div>
          <div className="stat">
            <div className="value">不删除原图</div>
            <div className="label">重复与相似只做引用</div>
          </div>
          <div className="stat">
            <div className="value">事实与推断</div>
            <div className="label">分开标注，缺证据就留白</div>
          </div>
        </div>

        <p className="lede" style={{ marginTop: 28, fontSize: 16 }}>
          当前为阶段 0：素材上传、元数据提取、去重与画质分析已经跑通；事件聚类、AI 写作与杂志排版
          在后续阶段按顺序交付。
        </p>
      </main>

      <footer className="footer">
        <span>Travel Story · A 版 MVP</span>
        <span className="mono">阶段 0 · 零付费运行</span>
      </footer>
    </div>
  );
}
