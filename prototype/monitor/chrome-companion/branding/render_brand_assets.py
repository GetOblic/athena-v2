#!/usr/bin/env python3
"""Derive Browser Assistant icons from the official Athena application icon.

The pictorial mark is the colored image embedded in app/icon.svg, clipped by
the circular mask embedded beside it. Sizes are resized from that mark.
Store tiles use the same mark, the Athena orange, the Athena background,
and Geist. This script does not draw a replacement logo.
"""

from __future__ import annotations

import base64
import io
import re
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[4]
COMPANION = Path(__file__).resolve().parents[1]
ICON_SVG = ROOT / "app" / "icon.svg"
GEIST_VARIABLE = (
    ROOT
    / "node_modules"
    / "next"
    / "dist"
    / "next-devtools"
    / "server"
    / "font"
    / "geist-latin.woff2"
)
ICON_DIR = COMPANION / "branding" / "icons"
STORE_DIR = COMPANION / "store-assets"

ORANGE = (255, 102, 0)
BACKGROUND = (11, 11, 15)
WHITE = (255, 255, 255)
MUTED = (162, 162, 164)

ICON_SIZES = (16, 32, 48, 128)


def official_mark() -> Image.Image:
    svg = ICON_SVG.read_text()
    encoded = re.findall(r'data:image/png;base64,([^"]+)', svg)
    if len(encoded) != 2:
        raise SystemExit(f"Expected the official icon to contain 2 embedded PNGs, found {len(encoded)}")
    images = [Image.open(io.BytesIO(base64.b64decode(item))) for item in encoded]
    mask, color = images
    if mask.mode not in ("L", "1") or color.mode != "RGB" or mask.size != color.size:
        raise SystemExit(f"Unexpected official icon layers: {mask.mode} {mask.size} / {color.mode} {color.size}")
    marked = color.convert("RGBA")
    marked.putalpha(mask.convert("L"))
    return marked


def load_geist(cache: dict[int, Path], weight: int, size: int) -> ImageFont.FreeTypeFont:
    if weight not in cache:
        font = TTFont(GEIST_VARIABLE)
        instantiateVariableFont(font, {"wght": float(weight)}, inplace=True, updateFontNames=False)
        font.flavor = None
        target = Path(f"/tmp/athena-geist-{weight}.ttf")
        font.save(target)
        cache[weight] = target
    return ImageFont.truetype(cache[weight], size)


def text_width(text: str, font: ImageFont.FreeTypeFont, tracking: float) -> int:
    width = sum(font.getlength(character) for character in text)
    if len(text) > 1:
        width += tracking * (len(text) - 1)
    return round(width)


def draw_tracked(
    draw: ImageDraw.ImageDraw,
    origin: tuple[int, int],
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: tuple[int, int, int],
    tracking: float,
) -> None:
    x, y = origin
    top = font.getbbox(text)[1]
    for character in text:
        draw.text((x, y - top), character, font=font, fill=fill)
        x += font.getlength(character) + tracking


def paste_mark(canvas: Image.Image, mark: Image.Image, box: tuple[int, int, int]) -> None:
    x, y, size = box
    icon = mark.resize((size, size), Image.Resampling.LANCZOS)
    canvas.paste(icon, (x, y), icon)


def render_lockup(
    mark: Image.Image,
    fonts: dict[int, Path],
    size: tuple[int, int],
    logo: int,
    title_size: int,
    subtitle_size: int,
    description_size: int,
    pad_x: int,
    gap: int,
    align: str = "left",
) -> Image.Image:
    scale = 2
    width, height = size
    canvas = Image.new("RGB", (width * scale, height * scale), BACKGROUND)
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, width * scale, 4 * scale), fill=ORANGE)
    logo_px = logo * scale

    title_font = load_geist(fonts, 700, title_size * scale)
    subtitle_font = load_geist(fonts, 500, subtitle_size * scale)
    title = "ATHENA"
    subtitle = "Browser Assistant"
    title_tracking = round(-0.025 * title_size * scale)
    subtitle_tracking = 0
    description = "Collects market intelligence for Athena."
    description_font = load_geist(fonts, 400, description_size * scale) if description_size else None
    text_w = max(
        text_width(title, title_font, title_tracking),
        text_width(subtitle, subtitle_font, subtitle_tracking),
        text_width(description, description_font, 0) if description_font else 0,
    )
    group_w = logo_px + gap * scale + text_w
    origin_x = (width * scale - group_w) // 2 if align == "center" else pad_x * scale
    paste_mark(canvas, mark, (origin_x, (height * scale - logo_px) // 2, logo_px))
    block_height = title_size * scale + gap * scale + subtitle_size * scale
    if description_size:
        block_height += (gap + description_size) * scale
    text_x = origin_x + logo_px + gap * scale
    text_y = (height * scale - block_height) // 2
    draw_tracked(draw, (text_x, text_y), title, title_font, ORANGE, title_tracking)
    draw_tracked(
        draw,
        (text_x, text_y + (title_size + gap) * scale),
        subtitle,
        subtitle_font,
        WHITE,
        subtitle_tracking,
    )
    if description_font:
        draw_tracked(
            draw,
            (text_x, text_y + (title_size + gap + subtitle_size + gap) * scale),
            description,
            description_font,
            MUTED,
            0,
        )
    return canvas.resize(size, Image.Resampling.LANCZOS)


def save_png(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, format="PNG", optimize=False, compress_level=9)


def main() -> None:
    mark = official_mark()
    fonts: dict[int, Path] = {}
    for size in ICON_SIZES:
        save_png(mark.resize((size, size), Image.Resampling.LANCZOS), ICON_DIR / f"icon-{size}.png")
    save_png(Image.open(ICON_DIR / "icon-128.png"), STORE_DIR / "icon-128.png")
    save_png(
        render_lockup(mark, fonts, (440, 280), logo=148, title_size=34, subtitle_size=16, description_size=0, pad_x=36, gap=10),
        STORE_DIR / "promo-tile-440x280.png",
    )
    save_png(
        render_lockup(
            mark,
            fonts,
            (1400, 560),
            logo=300,
            title_size=84,
            subtitle_size=32,
            description_size=22,
            pad_x=88,
            gap=16,
            align="center",
        ),
        STORE_DIR / "marquee-1400x560.png",
    )


if __name__ == "__main__":
    main()
