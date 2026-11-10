"""把杂志渲染成 PDF。

实现方式：逐页元素截图（2x）→ 用 Pillow 合成 PDF。
为什么不用 page.pdf()：Chrome 对固定高度页面的分页取整会随机多吐页（实测 23 页变 31 页），
而且一旦内容溢出就是**静默裁切**。截图法页数严格等于页面数，排版所见即所得。

代价：PDF 里的文字是位图，不可选中/搜索。等阶段 4 换成自托管 Chromium 后再回到矢量打印。

    python scripts/render_pdf.py --doc <document_id>
"""

from __future__ import annotations

import argparse
import hashlib
import io
import sys
from pathlib import Path

import httpx
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services"))

from sqlalchemy import select  # noqa: E402

from app.core.db import get_session_factory  # noqa: E402
from app.db.models import MagazineDocument, RenderArtifact, Trip  # noqa: E402

SCALE = 2  # 96dpi * 2 = 192dpi
DPI = 96 * SCALE


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--doc", required=True)
    parser.add_argument("--email", default="eval-20261110t065415z@example.com")
    parser.add_argument("--password", default="eval-password-123")
    parser.add_argument("--web", default="http://localhost:3000")
    parser.add_argument("--api", default="http://localhost:8000")
    parser.add_argument("--out", default=None)
    parser.add_argument("--keep-png", action="store_true")
    args = parser.parse_args()

    session = get_session_factory()()
    document = session.get(MagazineDocument, args.doc)
    if document is None:
        print(f"找不到文档: {args.doc}")
        return 1
    expected_pages = document.page_count
    trip = session.get(Trip, document.trip_id)

    with httpx.Client(base_url=args.api, timeout=60.0) as client:
        login = client.post("/api/auth/login", json={"email": args.email, "password": args.password})
        if login.status_code != 200:
            print(f"登录失败: {login.status_code} {login.text[:200]}")
            return 1
        token = client.cookies.get("tm_session")
        if not token:
            print("没拿到会话 Cookie")
            return 1

    out_path = Path(args.out) if args.out else ROOT / "data" / "renders" / f"{args.doc}.pdf"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    png_dir = out_path.parent / f"{args.doc}-pages"

    from playwright.sync_api import sync_playwright

    url = f"{args.web}/magazine/{args.doc}/print"
    with sync_playwright() as p:
        browser = None
        for channel in ("chrome", "msedge"):
            try:
                browser = p.chromium.launch(channel=channel, headless=True)
                print(f"browser: {channel}")
                break
            except Exception as exc:  # noqa: BLE001
                print(f"启动 {channel} 失败: {str(exc).splitlines()[0]}")
        if browser is None:
            print("没有可用的本机浏览器（Chrome/Edge），无法渲染 PDF")
            return 1

        context = browser.new_context(
            viewport={"width": 1100, "height": 1500}, device_scale_factor=SCALE
        )
        context.add_cookies(
            [
                {
                    "name": "tm_session",
                    "value": token,
                    "domain": "localhost",
                    "path": "/",
                    "httpOnly": True,
                    "sameSite": "Lax",
                }
            ]
        )
        page = context.new_page()
        page.goto(url, wait_until="networkidle", timeout=120_000)
        page.wait_for_selector(".page", timeout=60_000)

        stats = page.evaluate(
            """async () => {
                const imgs = [...document.images];
                imgs.forEach(i => { i.loading = 'eager'; });
                await Promise.all(imgs.map(i => i.complete ? Promise.resolve()
                    : new Promise(r => { i.onload = r; i.onerror = r; })));
                const pages = [...document.querySelectorAll('.page')];
                return { total: imgs.length, loaded: imgs.filter(i => i.naturalWidth > 0).length,
                         pages: pages.length,
                         overflow: pages.map((el, i) => ({ i, over: el.scrollHeight - el.clientHeight }))
                                          .filter(row => row.over > 1) };
            }"""
        )
        if stats["overflow"]:
            print(f"内容溢出，拒绝出 PDF: {stats['overflow']}")
            browser.close()
            return 1

        page.emulate_media(media="print")
        png_dir.mkdir(parents=True, exist_ok=True)
        images: list[Image.Image] = []
        for index in range(stats["pages"]):
            target = page.locator(".page").nth(index)
            buffer = target.screenshot(type="png")
            with Image.open(io.BytesIO(buffer)) as shot:
                images.append(shot.convert("RGB").copy())
        browser.close()

    print(f"页面数={stats['pages']} 图片 {stats['loaded']}/{stats['total']} 已解码")

    if args.keep_png:
        for index, image in enumerate(images, start=1):
            image.save(png_dir / f"page-{index:02d}.png")

    images[0].save(
        out_path,
        format="PDF",
        save_all=True,
        append_images=images[1:],
        resolution=DPI,
        title="Travel Story",
    )
    for image in images:
        image.close()

    actual_pages = len(images)
    size_mb = out_path.stat().st_size / 1048576
    print(f"PDF: {out_path}  {actual_pages} 页  {size_mb:.1f} MB  ({DPI}dpi)")

    if expected_pages is not None and actual_pages != expected_pages:
        print(f"页数不一致：期望 {expected_pages}，实际 {actual_pages} —— 判失败")
        return 1

    digest = hashlib.sha256(out_path.read_bytes()).hexdigest()
    key = f"renders/{document.id}.pdf"
    dest = ROOT / "storage" / key
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(out_path.read_bytes())
    existing = session.scalar(
        select(RenderArtifact).where(
            RenderArtifact.document_id == document.id, RenderArtifact.kind == "pdf"
        )
    )
    if existing is None:
        session.add(
            RenderArtifact(
                document_id=document.id,
                kind="pdf",
                storage_key=key,
                bytes=out_path.stat().st_size,
                sha256=digest,
            )
        )
    else:
        existing.storage_key = key
        existing.bytes = out_path.stat().st_size
        existing.sha256 = digest
    document.status = "ready"
    session.commit()
    session.close()

    print(f"sha256: {digest}")
    print(f"旅行: {trip.title if trip else '?'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
