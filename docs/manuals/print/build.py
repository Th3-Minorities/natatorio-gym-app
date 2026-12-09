"""Builds the PDFs in this folder: the one-page printables (*.html here) and the four manuals (../*.md).

Needs Microsoft Edge and the Python packages markdown, qrcode and pymupdf (fitz).
Run: py docs/manuals/print/build.py [preview_folder]
With a preview folder, it also saves a PNG of every printable page and the first page of each manual there.
"""
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import pymupdf as fitz
import markdown
import qrcode
import qrcode.image.svg

HERE = Path(__file__).resolve().parent
MANUALS = HERE.parent
URL = "https://gimnasiopesas.uprm.edu"
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")

MANUAL_CSS = """
@page { size: Letter; margin: 0.7in; }
body { font-family: "Segoe UI", Arial, sans-serif; font-size: 11.5pt; line-height: 1.4; color: #000; }
h1 { font-size: 22pt; } h2 { font-size: 16pt; margin-top: 18pt; border-bottom: 1.5pt solid #000; }
h3 { font-size: 13pt; } h2, h3 { break-after: avoid; }
table { border-collapse: collapse; width: 100%; } th, td { border: 1pt solid #000; padding: 3pt 6pt; text-align: left; vertical-align: top; }
tr { break-inside: avoid; } blockquote { border-left: 3pt solid #000; margin-left: 0; padding-left: 10pt; }
code { font-family: Consolas, monospace; } a { color: #000; }
"""


def pdf(html: Path, out: Path, profile: str) -> None:
    subprocess.run([str(EDGE), "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
                    f"--user-data-dir={profile}", f"--print-to-pdf={out}", html.as_uri()],
                   check=True, capture_output=True, timeout=120)


def main() -> None:
    preview = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    qrcode.make(URL, image_factory=qrcode.image.svg.SvgPathImage, border=2).save(HERE / "qr-gimnasiopesas.svg")

    with tempfile.TemporaryDirectory() as tmp:
        built = []
        for html in sorted(HERE.glob("*.html")):
            out = HERE / f"{html.stem}.pdf"
            pdf(html, out, tmp + "/edge")
            built.append((out, None))

        for md in sorted(MANUALS.glob("*.md")):
            text = md.read_text(encoding="utf-8")
            body = markdown.markdown(text, extensions=["tables", "toc"])
            # Links between manuals point at the sibling PDFs.
            body = re.sub(r'href="(\w+)\.(es|en)\.md(#[^"]*)?"', r'href="manual-\1.\2.pdf"', body)
            title = text.splitlines()[0].lstrip("# ")
            lang = md.stem.split(".")[1]
            page = Path(tmp) / f"manual-{md.stem}.html"
            page.write_text(f'<!DOCTYPE html><html lang="{lang}"><head><meta charset="utf-8"><title>{title}</title>'
                            f"<style>{MANUAL_CSS}</style></head><body>{body}</body></html>", encoding="utf-8")
            out = HERE / f"manual-{md.stem}.pdf"
            pdf(page, out, tmp + "/edge")
            built.append((out, 1))

    for out, pages in built:
        with fitz.open(out) as doc:
            print(f"{out.name}: {doc.page_count} page(s)")
            if preview:
                preview.mkdir(parents=True, exist_ok=True)
                for i in range(min(pages or doc.page_count, doc.page_count)):
                    doc[i].get_pixmap(dpi=110).save(preview / f"{out.stem}-p{i + 1}.png")


if __name__ == "__main__":
    main()
