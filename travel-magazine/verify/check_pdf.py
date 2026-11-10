"""门禁用：校验最近一次渲染的 PDF 与数据库里的页数一致。

    python verify/check_pdf.py [--file path.pdf]

退出码：0 = 通过（或没有产物，SKIP 由调用方处理），1 = 不一致。
"""

from __future__ import annotations

import argparse
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RENDERS = ROOT / "data" / "renders"
DB = ROOT / "data" / "app.db"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--file", default=None)
    args = parser.parse_args()

    if not RENDERS.is_dir():
        print("没有 renders 目录")
        return 2

    pdfs = sorted(RENDERS.glob("*.pdf"), key=lambda p: p.stat().st_mtime, reverse=True)
    if args.file:
        pdfs = [Path(args.file)]
    if not pdfs:
        print("没有 PDF 产物")
        return 2

    latest = pdfs[0]
    document_id = latest.stem
    from pypdf import PdfReader

    pages = len(PdfReader(str(latest)).pages)
    size_mb = latest.stat().st_size / 1048576

    if not DB.is_file():
        print(f"{latest.name}: {pages} 页 {size_mb:.1f}MB（无数据库，跳过页数比对）")
        return 0

    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    row = con.execute(
        "select page_count, status from magazine_documents where id = ?", (document_id,)
    ).fetchone()
    if row is None:
        print(f"{latest.name}: 数据库里没有对应文档")
        return 1

    expected, status = row
    if expected != pages:
        print(f"页数不一致：文档 {expected} 页，PDF {pages} 页")
        return 1
    if pages < 2 or size_mb < 0.1:
        print(f"产物异常：{pages} 页 / {size_mb:.2f}MB")
        return 1

    print(f"{latest.name}: {pages} 页 = 文档页数，{size_mb:.1f}MB，status={status}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
