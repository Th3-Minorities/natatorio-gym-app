"""Builds the PDFs in this folder: the one-page printables (*.html here) and the four manuals (../*.md).

Needs Microsoft Edge, the Python packages markdown, qrcode and pymupdf (fitz), and the frontend's
node_modules (npm ci in frontend), which hold the app's font (Inter).
Run: py docs/manuals/print/build.py [preview_folder]
With a preview folder, it also saves a PNG of every page there.

Each manual gets a cover, a back page with its version and revision history (from git), a table of
contents with page numbers, a running header and a "page X of Y" footer. Edge prints each manual twice:
the first print says on which page each heading landed, the second fills in the contents page.
"""
import html as htmllib
import re
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

import pymupdf as fitz
import markdown
import qrcode
import qrcode.image.svg

HERE = Path(__file__).resolve().parent
MANUALS = HERE.parent
REPO = HERE.parents[2]
URL = "https://gimnasiopesas.uprm.edu"
REPO_URL = "https://github.com/Th3-Minorities/natatorio-gym-app/blob/main/"
EDGE = Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
FONT = REPO / "frontend/node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2"

# Structural labels only. The brand texts are the dashboard's (frontend/src/i18n, brandCampus and brandName).
LABELS = {
    "es": dict(contents="Contenido", page="Página", of="de", version="Versión", date="Fecha",
               contact="Contacto", history="Historial de revisiones", campus="RUM", brand="Gimnasio de pesas"),
    "en": dict(contents="Contents", page="Page", of="of", version="Version", date="Date",
               contact="Contact", history="Revision history", campus="UPRM", brand="Weight Gym"),
}
NOTE = re.compile(r"<p>(<strong>(?:Aviso|Notice|Nota|Note|Importante|Important):</strong>.*?)</p>", re.S)
HEADING = re.compile(r'<h([23]) id="([^"]+)">(.*?)</h\1>', re.S)


def pdf(page: Path, out: Path, profile: str) -> None:
    subprocess.run([str(EDGE), "--headless=new", "--disable-gpu", "--no-pdf-header-footer",
                    "--generate-pdf-document-outline", f"--user-data-dir={profile}",
                    f"--print-to-pdf={out}", page.as_uri()], check=True, capture_output=True, timeout=120)


def versions(md: Path) -> list[str]:
    """Dates of the commits that changed the manual in either language, newest first; today too if it has
    unsaved changes. Both languages share one version number."""
    git = ["git", "-C", str(REPO)]
    both = [str(p) for p in MANUALS.glob(md.stem.split(".")[0] + ".*.md")]
    dates = subprocess.run(git + ["log", "--format=%cs", "--"] + both,
                           capture_output=True, text=True, check=True).stdout.split()
    dates = sorted(set(dates), reverse=True)
    if subprocess.run(git + ["status", "--porcelain", "--"] + both, capture_output=True, text=True).stdout.strip():
        today = date.today().isoformat()
        dates = [today] + [d for d in dates if d != today]
    return dates or [date.today().isoformat()]


def link(match: re.Match) -> str:
    href = match.group(1)
    sibling = re.fullmatch(r"(\w+)\.(es|en)\.md(#.*)?", href)
    if sibling:  # Links between manuals point at the sibling PDFs.
        return f'href="manual-{sibling[1]}.{sibling[2]}.pdf"'
    if href.startswith(("http", "#", "mailto:")):
        return match.group(0)
    path, _, anchor = href.partition("#")
    repo_path = (MANUALS / path).resolve().relative_to(REPO).as_posix()
    return f'href="{REPO_URL}{repo_path}{"#" + anchor if anchor else ""}" data-path="{repo_path}"'


def manual_html(md: Path, pages: list[int] | None) -> tuple[str, int]:
    lang = md.stem.split(".")[1]
    t = LABELS[lang]
    text = md.read_text(encoding="utf-8")
    text = re.sub(r"_{3,}", '<span class="fill"></span>', text)  # "____" is a line to write on.
    body = markdown.markdown(text, extensions=["tables", "toc", "fenced_code"], tab_length=2)  # The manuals nest lists by 2 or 3 spaces.
    body = re.sub(r'href="([^"]+)"', link, body)
    front = re.match(r'<h1 id="[^"]*">(.*?)</h1>\s*<p>(.*?)</p>\s*<p>(<a [^>]*>.*?</a>)</p>\s*', body, re.S)
    title, intro, other_language = front.groups()
    body = NOTE.sub(r'<aside class="callout"><p>\1</p></aside>', body[front.end():])

    dates = versions(md)
    version = f"{t['version']} {len(dates)} · {dates[0]}"
    toc, outline, n2, n3 = [], [], 0, 0
    for i, (level, anchor, heading) in enumerate(HEADING.findall(body)):
        n2, n3 = (n2 + 1, 0) if level == "2" else (n2, n3 + 1)
        number = f"{n2}" if level == "2" else f"{n2}.{n3}"
        page = pages[i] if pages else ""
        outline.append([int(level) - 1, f"{number} {htmllib.unescape(re.sub(r'<[^>]+>', '', heading))}"])
        toc.append(f'<li class="t{int(level) - 1}"><a href="#{anchor}"><span class="n">{number}</span>'
                   f'<span>{heading}</span><span class="dots"></span><span class="pg">{page}</span></a></li>')
    history = "".join(f"<tr><td>{len(dates) - i}</td><td>{d}</td></tr>" for i, d in enumerate(dates))
    plain_title = htmllib.unescape(re.sub(r"<[^>]+>", "", title))

    page_rule = (f'@page body {{ @top-left {{ content: "{plain_title}"; }} @top-right {{ content: "{t["campus"]} {t["brand"]}"; }}'
                 f' @bottom-left {{ content: "{version}"; }}'
                 f' @bottom-right {{ content: "{t["page"]} " counter(page) " {t["of"]} " counter(pages); }} }}')
    doc = f"""<!DOCTYPE html><html lang="{lang}"><head><meta charset="utf-8"><title>{plain_title}</title>
<link rel="stylesheet" href="{(HERE / 'print.css').as_uri()}"><link rel="stylesheet" href="{(HERE / 'manual.css').as_uri()}">
<style>{page_rule}</style></head><body>
<section class="cover"><div class="cover-band">
<div class="brand"><img src="{(HERE / 'brand-mark.svg').as_uri()}" alt=""><div><p class="brand-campus">{t['campus']}</p><p class="brand-name">{t['brand']}</p></div></div>
<p class="cover-title">{title}</p></div>
<div class="cover-body"><p class="cover-audience">{intro}</p>
<div class="cover-meta"><div><span class="meta-label">{t['version']}</span>{len(dates)}</div><div><span class="meta-label">{t['date']}</span>{dates[0]}</div></div></div></section>
<section class="imprint"><p class="imprint-title">{title}</p><p>{version}</p><p>{other_language}</p>
<p class="meta-label">{t['contact']}</p><span class="fill"></span><span class="fill"></span>
<p class="meta-label">{t['history']}</p><table><thead><tr><th>{t['version']}</th><th>{t['date']}</th></tr></thead><tbody>{history}</tbody></table></section>
<nav class="toc"><p class="toc-title">{t['contents']}</p><ol>{''.join(toc)}</ol></nav>
<main>{body}</main></body></html>"""
    return doc, outline


def build_manual(md: Path, tmp: str) -> Path:
    out = HERE / f"manual-{md.stem}.pdf"
    page = Path(tmp) / f"manual-{md.stem}.html"
    pages = None
    for _ in range(2):
        doc, outline = manual_html(md, pages)
        page.write_text(doc, encoding="utf-8")
        pdf(page, out, tmp + "/edge")
        with fitz.open(out) as printed:
            found = [p for level, _, p in printed.get_toc() if level >= 1]
        if len(found) != len(outline):
            sys.exit(f"{out.name}: {len(outline)} headings but {len(found)} in the PDF outline")
        if found == pages:
            # Edge sometimes repeats a heading's text in its bookmarks: write them again, numbered as in the contents.
            fixed = Path(tmp) / out.name
            with fitz.open(out) as printed:
                printed.set_toc([[level, title, p] for (level, title), p in zip(outline, pages)])
                # Links to the other manuals were resolved against the temp folder: keep only the file name.
                for page_ in printed:
                    for ln in page_.get_links():
                        target = ln.get("file") or ln.get("uri", "")
                        if target.startswith(("file:///", "/C:/")):
                            page_.update_link({"kind": fitz.LINK_URI, "xref": ln["xref"], "from": ln["from"],
                                               "uri": target.rsplit("/", 1)[1]})
                printed.save(fixed, garbage=3, deflate=True)
            fixed.replace(out)
            return out
        pages = found
    sys.exit(f"{out.name}: the contents page numbers moved on the second print")


def main() -> None:
    preview = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if not FONT.exists():
        sys.exit("The app's font is missing: run npm ci in frontend first.")
    qrcode.make(URL, image_factory=qrcode.image.svg.SvgPathImage, border=2).save(HERE / "qr-gimnasiopesas.svg")

    with tempfile.TemporaryDirectory() as tmp:
        sheets = []
        for page in sorted(HERE.glob("*.html")):
            out = HERE / f"{page.stem}.pdf"
            pdf(page, out, tmp + "/edge")
            sheets.append(out)
        manuals = [build_manual(md, tmp) for md in sorted(MANUALS.glob("*.md"))]

    failed = False
    for out in sheets + manuals:
        with fitz.open(out) as doc:
            print(f"{out.name}: {doc.page_count} page(s)")
            if out in sheets and doc.page_count != 1:
                print(f"  {out.name} must fit one page")
                failed = True
            if preview:
                preview.mkdir(parents=True, exist_ok=True)
                for i in range(doc.page_count):
                    doc[i].get_pixmap(dpi=80).save(preview / f"{out.stem}-p{i + 1}.png")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
