#!/usr/bin/env python3
"""
Regenerate assets/images/media-vault-cover.jpg (1280x720 Bento banner)
automatically from the latest site blog covers, music releases, and frames.

Uses frontmatter `cover_position` when present, or the same saliency +
upper-half skin + lower-text-suppression focal detector used by the frontend.
"""

from __future__ import annotations

import math
import re
from datetime import datetime
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT / "assets" / "images" / "media-vault-cover.jpg"
MOBILE_OUT_PATH = ROOT / "assets" / "images" / "media-vault-cover-mobile.jpg"

WIDTH = 1440
HEIGHT = 600
MOBILE_WIDTH = 800
MOBILE_HEIGHT = 590
PAD = 14
MOBILE_PAD = 12
GAP = 12

BG_COLOR = (16, 12, 26)
DOT_COLOR = (30, 24, 48)
TILE_BG = (24, 19, 40)

UI_EXCLUDE_PARTS = (
    "/emotes/",
    "/squiggles/",
    "/music/",
    "bg-pattern-",
    "sparkles",
    "github-",
    "arrow-",
    "spiral-",
    "/bsod.",
    "embed.png",
    "media-vault-cover",
)

RASTER_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_ASSET_EXTS = RASTER_EXTS | {".gif"}
ASSETS_ROOT = (ROOT / "assets").resolve()


def parse_frontmatter(md_path: Path) -> tuple[dict[str, str], str]:
    text = md_path.read_text(encoding="utf-8", errors="ignore")
    if not text.startswith("---"):
        return {}, text
    parts = text.split("---", 2)
    if len(parts) < 3:
        return {}, text
    meta: dict[str, str] = {}
    for line in parts[1].splitlines():
        m = re.match(r"^([A-Za-z0-9_-]+):\s*(.+?)\s*$", line)
        if not m:
            continue
        k, v = m.group(1), m.group(2).strip()
        if (v.startswith('"') and v.endswith('"')) or (v.startswith("'") and v.endswith("'")):
            v = v[1:-1]
        meta[k] = v
    return meta, parts[2]


def parse_date(raw: str, fallback_ts: float) -> float:
    if not raw:
        return fallback_ts
    clean = raw.strip().split()[0]
    for fmt in ("%Y-%m-%d", "%Y/%m/%d"):
        try:
            return datetime.strptime(clean, fmt).timestamp()
        except ValueError:
            pass
    return fallback_ts


def resolve_local_asset(web_path: str) -> Path | None:
    if not web_path or "://" in web_path or "\\" in web_path:
        return None
    rel = web_path.split("?", 1)[0].split("#", 1)[0].lstrip("/")
    if not rel:
        return None
    parts = rel.split("/")
    if any(part in ("", ".", "..") for part in parts):
        return None
    joined = ROOT / rel
    try:
        resolved = joined.resolve()
        assets_root = ASSETS_ROOT.resolve()
    except OSError:
        return None
    if resolved != assets_root and assets_root not in resolved.parents:
        return None
    if resolved.suffix.lower() not in ALLOWED_ASSET_EXTS:
        return None
    if resolved.is_file():
        return resolved
    return None


def parse_object_position_pct(pos: str) -> tuple[float, float] | None:
    if not pos:
        return None
    tokens = pos.strip().lower().split()
    kw = {"left": 0.0, "top": 0.0, "center": 0.5, "right": 1.0, "bottom": 1.0}
    vals: list[float] = []
    for tok in tokens[:2]:
        if tok in kw:
            vals.append(kw[tok])
        elif tok.endswith("%"):
            try:
                vals.append(max(0.0, min(1.0, float(tok[:-1]) / 100.0)))
            except ValueError:
                return None
    if not vals:
        return None
    if len(vals) == 1:
        tok0 = tokens[0]
        if tok0 in ("top", "bottom"):
            return (0.5, vals[0])
        return (vals[0], 0.5)
    return (vals[0], vals[1])


def compute_saliency_align(img: Image.Image, target_ar: float) -> tuple[float, float]:
    """Compute focal alignment (align_x, align_y) in [0, 1] for Pillow ImageOps.fit."""
    grid = 48
    small = img.convert("RGB").resize((grid, grid), Image.Resampling.BILINEAR)
    px = small.load()
    gray = [[0.0] * grid for _ in range(grid)]
    for y in range(grid):
        for x in range(grid):
            r, g, b = px[x, y]
            gray[y][x] = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0

    att = [[0.0] * grid for _ in range(grid)]
    for y in range(grid):
        ry = (y + 0.5) / grid
        y_prev = y - 1 if y > 0 else 0
        y_next = y + 1 if y < grid - 1 else grid - 1
        upper_prior = 0.03 * max(0.0, 1.0 - ry / 0.6)
        for x in range(grid):
            rx = (x + 0.5) / grid
            x_prev = x - 1 if x > 0 else 0
            x_next = x + 1 if x < grid - 1 else grid - 1
            r, g, b = px[x, y]
            lum = gray[y][x]

            gx = abs(gray[y][x_next] - gray[y][x_prev])
            gy = abs(gray[y_next][x] - gray[y_prev][x])
            edge = min(math.hypot(gx, gy), 0.16) * 1.25

            mx = max(r, g, b)
            mn = min(r, g, b)
            sat = (mx - mn) / (mx + 1.0)
            skin = 0.0
            if (
                r > 60
                and g > 40
                and b > 20
                and r > g
                and r > b
                and 8 <= (r - g) <= 95
                and sat < 0.72
            ):
                skin = 0.75 if ry < 0.52 else 0.15

            white_penalty = 0.25 if (lum > 0.78 and sat < 0.20 and ry > 0.48) else 0.0
            horiz_bias = 1.0 - 0.35 * abs(rx - 0.5)
            att[y][x] = max(0.0, edge + skin + upper_prior - white_penalty) * horiz_bias

    w, h = img.size
    im_ar = w / float(max(1, h))
    if im_ar < target_ar * 0.98:
        win_h = max(4, min(grid - 1, round(grid * (im_ar / target_ar))))
        row_s = [sum(att[y]) for y in range(grid)]
        best_y = 0
        best_s = -1e9
        for y0 in range(0, grid - win_h + 1):
            s = sum(row_s[y0 : y0 + win_h])
            if y0 > 0 and row_s[y0] > row_s[y0 - 1] * 1.15:
                s -= row_s[y0] * 0.15
            if s > best_s:
                best_s = s
                best_y = y0
        align_y = best_y / float(max(1, grid - win_h))
        return (0.5, align_y)

    if im_ar > target_ar * 1.02:
        win_w = max(4, min(grid - 1, round(grid * (target_ar / im_ar))))
        col_s = [sum(att[y][x] for y in range(grid)) for x in range(grid)]
        best_x = 0
        best_s = -1e9
        for x0 in range(0, grid - win_w + 1):
            s = sum(col_s[x0 : x0 + win_w])
            if s > best_s:
                best_s = s
                best_x = x0
        align_x = best_x / float(max(1, grid - win_w))
        return (align_x, 0.25)

    return (0.5, 0.5)


def collect_candidates():
    posts = []
    posts_dir = ROOT / "pages" / "_posts"
    if posts_dir.is_dir():
        for md in sorted(posts_dir.glob("*.md")):
            meta, body = parse_frontmatter(md)
            mtime = md.stat().st_mtime
            m_fn = re.match(r"^(\d{4}-\d{2}-\d{2})-", md.name)
            ts = parse_date(meta.get("date") or (m_fn.group(1) if m_fn else ""), mtime)
            try:
                blog_no = int(meta.get("blog_no", "0"))
            except ValueError:
                blog_no = 0
            media_path = resolve_local_asset(meta.get("media", ""))
            posts.append(
                {
                    "ts": ts,
                    "blog_no": blog_no,
                    "media": media_path,
                    "cover_position": meta.get("cover_position", ""),
                    "body": body,
                }
            )
    posts.sort(key=lambda p: (p["ts"], p["blog_no"]), reverse=True)

    # Latest blog covers (prefer crisp raster over animated gif first, then all)
    blog_covers: list[tuple[Path, str]] = []
    for prefer_raster in (True, False):
        for p in posts:
            mp: Path | None = p["media"]
            if not mp:
                continue
            is_raster = mp.suffix.lower() in RASTER_EXTS
            if is_raster != prefer_raster:
                continue
            blog_covers.append((mp, p["cover_position"]))

    # Music releases newest first
    music_covers: list[tuple[Path, str]] = []
    ventures_dir = ROOT / "pages" / "ventures"
    releases = []
    if ventures_dir.is_dir():
        for md in ventures_dir.glob("*.md"):
            meta, _ = parse_frontmatter(md)
            if meta.get("music") != "release":
                continue
            asset = resolve_local_asset(
                meta.get("cover") or meta.get("new_image") or meta.get("media") or ""
            )
            if not asset:
                continue
            ts = parse_date(meta.get("release_date", ""), md.stat().st_mtime)
            releases.append((ts, asset, meta.get("cover_position", "")))
    releases.sort(key=lambda r: r[0], reverse=True)
    for _, asset, pos in releases:
        music_covers.append((asset, pos))

    # Inline images from assets/images ranked by referencing post recency + resolution
    frames: list[tuple[tuple[float, int, float], Path, str]] = []
    img_root = ROOT / "assets" / "images"
    if img_root.is_dir():
        for p in img_root.rglob("*"):
            if not p.is_file() or p.suffix.lower() not in RASTER_EXTS:
                continue
            web = "/" + p.relative_to(ROOT).as_posix()
            if any(excl in web for excl in UI_EXCLUDE_PARTS):
                continue
            try:
                with Image.open(p) as im:
                    w, h = im.size
            except Exception:
                continue
            if w < 320 or h < 200:
                continue

            # Match referencing post date/no if any
            assoc_ts = 0.0
            assoc_no = 0
            for post in posts:
                if web in post["body"]:
                    assoc_ts = post["ts"]
                    assoc_no = post["blog_no"]
                    break
            # Boost genuine hardware / scene screenshots without large white watermark text overlays
            ar = w / float(max(1, h))
            landscape_bonus = 1 if ar >= 1.25 else 0
            frames.append(((assoc_ts, assoc_no, landscape_bonus, w * h, web), p, ""))

    frames.sort(key=lambda x: x[0], reverse=True)
    frame_list = [(item[1], item[2]) for item in frames]
    return blog_covers, music_covers, frame_list


def pick_five_tiles():
    blog_covers, music_covers, frames = collect_candidates()
    used: set[Path] = set()

    def take(pool: list[tuple[Path, str]]) -> tuple[Path, str] | None:
        for path, pos in pool:
            res = path.resolve()
            if res not in used:
                used.add(res)
                return path, pos
        return None

    hero = take(blog_covers) or take(frames) or take(music_covers)
    music_top = take(music_covers) or take(blog_covers) or take(frames)
    music_bot = take(music_covers) or take(blog_covers) or take(frames)
    frame_left = take(frames) or take(blog_covers)
    frame_mid = take(frames) or take(blog_covers)

    return [hero, music_top, frame_left, frame_mid, music_bot]


def draw_canvas_bg(w: int, h: int) -> Image.Image:
    canvas = Image.new("RGB", (w, h), BG_COLOR)
    draw = ImageDraw.Draw(canvas)
    step = 24
    for y in range(step // 2, h, step):
        for x in range(step // 2, w, step):
            draw.point((x, y), fill=DOT_COLOR)
    return canvas


def render_tile(canvas: Image.Image, box: tuple[int, int, int, int], item: tuple[Path, str] | None, border_rgb: tuple[int, int, int]):
    x0, y0, x1, y1 = box
    bw = x1 - x0
    bh = y1 - y0
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([x0, y0, x1 - 1, y1 - 1], fill=TILE_BG, outline=border_rgb, width=2)

    if not item:
        return
    img_path, override_pos = item
    inner_w = bw - 4
    inner_h = bh - 4
    target_ar = inner_w / float(max(1, inner_h))

    with Image.open(img_path) as raw:
        raw.seek(0)
        im = ImageOps.exif_transpose(raw).convert("RGB")
        align = parse_object_position_pct(override_pos) or compute_saliency_align(im, target_ar)
        cropped = ImageOps.fit(
            im,
            (inner_w, inner_h),
            method=Image.Resampling.LANCZOS,
            centering=align,
        )
    canvas.paste(cropped, (x0 + 2, y0 + 2))


def apply_cinema_vignette(canvas: Image.Image) -> Image.Image:
    """Apply subtle widescreen top/bottom & side vignette for cinematic contrast."""
    w, h = canvas.size
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    band = int(h * 0.12)
    for y in range(band):
        alpha = int(42 * ((band - y) / float(band)) ** 1.7)
        odraw.line([(0, y), (w, y)], fill=(8, 6, 16, alpha))
        odraw.line([(0, h - 1 - y), (w, h - 1 - y)], fill=(8, 6, 16, alpha))
    side = int(w * 0.03)
    for x in range(side):
        alpha = int(24 * ((side - x) / float(side)) ** 1.8)
        odraw.line([(x, 0), (x, h)], fill=(8, 6, 16, alpha))
        odraw.line([(w - 1 - x, 0), (w - 1 - x, h)], fill=(8, 6, 16, alpha))
    return Image.alpha_composite(canvas.convert("RGBA"), overlay).convert("RGB")


def render_banner(out_path: Path, w: int, h: int, slots: list[tuple[tuple[int, int, int, int], tuple[Path, str] | None, tuple[int, int, int]]]):
    canvas = draw_canvas_bg(w, h)
    for box, item, border_rgb in slots:
        render_tile(canvas, box, item, border_rgb)
    canvas = apply_cinema_vignette(canvas)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, format="JPEG", quality=92, optimize=True, progressive=True)


def main():
    picks = pick_five_tiles()

    # Desktop 2.4:1 ultrawide Bento layout geometry (1440x600)
    left_w = 860
    right_x0 = PAD + left_w + GAP
    right_x1 = WIDTH - PAD

    top_h = 336
    bot_y0 = PAD + top_h + GAP
    bot_y1 = HEIGHT - PAD

    mid_split_y = HEIGHT // 2
    mid_top_y1 = mid_split_y - GAP // 2
    mid_bot_y0 = mid_split_y + (GAP - GAP // 2)

    half_left_w = (left_w - GAP) // 2

    desktop_slots = [
        ((PAD, PAD, PAD + left_w, PAD + top_h), picks[0], (165, 214, 255)),
        ((right_x0, PAD, right_x1, mid_top_y1), picks[1], (224, 147, 151)),
        ((PAD, bot_y0, PAD + half_left_w, bot_y1), picks[2], (125, 211, 252)),
        ((PAD + half_left_w + GAP, bot_y0, PAD + left_w, bot_y1), picks[3], (196, 181, 253)),
        ((right_x0, mid_bot_y0, right_x1, bot_y1), picks[4], (180, 190, 254)),
    ]
    render_banner(OUT_PATH, WIDTH, HEIGHT, desktop_slots)

    # Phone-native Bento layout geometry (800x590): wide hero strip + 3 balanced frames below
    m_inner_w = MOBILE_WIDTH - 2 * MOBILE_PAD
    m_hero_h = 304
    m_bot_y0 = MOBILE_PAD + m_hero_h + GAP
    m_bot_y1 = MOBILE_HEIGHT - MOBILE_PAD
    m_col_w = (m_inner_w - 2 * GAP) // 3
    m_x1 = MOBILE_PAD + m_col_w
    m_x2 = m_x1 + GAP
    m_x3 = m_x2 + m_col_w
    m_x4 = m_x3 + GAP

    mobile_slots = [
        ((MOBILE_PAD, MOBILE_PAD, MOBILE_WIDTH - MOBILE_PAD, MOBILE_PAD + m_hero_h), picks[0], (165, 214, 255)),
        ((MOBILE_PAD, m_bot_y0, m_x1, m_bot_y1), picks[1], (224, 147, 151)),
        ((m_x2, m_bot_y0, m_x3, m_bot_y1), picks[3], (125, 211, 252)),
        ((m_x4, m_bot_y0, MOBILE_WIDTH - MOBILE_PAD, m_bot_y1), picks[4], (180, 190, 254)),
    ]
    render_banner(MOBILE_OUT_PATH, MOBILE_WIDTH, MOBILE_HEIGHT, mobile_slots)

    summary = ", ".join(p[0].name if p else "none" for p in picks)
    print(f"Generated {OUT_PATH.relative_to(ROOT)} ({WIDTH}x{HEIGHT}) & {MOBILE_OUT_PATH.relative_to(ROOT)} ({MOBILE_WIDTH}x{MOBILE_HEIGHT}) from [{summary}]")


if __name__ == "__main__":
    main()
