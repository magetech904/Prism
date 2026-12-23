#!/usr/bin/env python3
"""Build an editorial cover in the Off-White Editorial Cover style.

Usage:
  python prism-work/graphics/editorial_cover.py --photo portrait.jpg --out cover.png --brand "YOUR BRAND" --name "Full Name"

Requires Pillow and the fonts in C:/Windows/Fonts (Bodoni MT, Garamond,
French Script, Arial). Tested on Windows. Supply your own portrait/photo
and use it only with the subject's permission.
"""
from __future__ import annotations

from pathlib import Path
import argparse

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

FONTS = Path("C:/Windows/Fonts")
BOD_BLACK = str(FONTS / "BOD_BLAR.TTF")
BOD_BOLD = str(FONTS / "BOD_B.TTF")
BOD_REG = str(FONTS / "BOD_R.TTF")
GARA = str(FONTS / "GARA.TTF")
SCRIPT = str(FONTS / "FRSCRIPT.TTF")
SANS = str(FONTS / "arial.ttf")
SANS_B = str(FONTS / "arialbd.ttf")

INK = (17, 15, 13)
OFFWHITE = (247, 242, 233)
WARM = (168, 99, 56)


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def tracked_width(draw: ImageDraw.ImageDraw, text: str, f: ImageFont.FreeTypeFont, tracking: float) -> float:
    return draw.textlength(text, font=f) + max(0, len(text) - 1) * tracking


def draw_tracked(draw: ImageDraw.ImageDraw, xy: tuple[float, float], text: str, f: ImageFont.FreeTypeFont,
                 fill, tracking: float = 0, anchor: str = "l", shadow=None) -> None:
    """Draw tracked text. anchor l/c/r sets the horizontal origin."""
    total = tracked_width(draw, text, f, tracking)
    x, y = xy
    if anchor == "c":
        x -= total / 2
    elif anchor == "r":
        x -= total
    if shadow:
        sx, sy, scolor, sblur = shadow
        # Soft shadow drawn on its own layer for a print-like edge.
        layer = Image.new("RGBA", draw.im.size, (0, 0, 0, 0))
        ld = ImageDraw.Draw(layer)
        cx = x + sx
        for ch in text:
            ld.text((cx, y + sy), ch, font=f, fill=scolor)
            cx += draw.textlength(ch, font=f) + tracking
        layer = layer.filter(ImageFilter.GaussianBlur(sblur))
        # ImageDraw.im is a core imaging object; _image is the PIL image.
        draw._image.alpha_composite(layer)
    cx = x
    for ch in text:
        draw.text((cx, y), ch, font=f, fill=fill)
        cx += draw.textlength(ch, font=f) + tracking


def cover(src_path: Path, out_path: Path, variant: str, brand: str, name: str) -> Path:
    im = Image.open(src_path).convert("RGB").resize((1080, 1440), Image.Resampling.LANCZOS)
    # Gentle editorial grade: slightly richer contrast and a touch less
    # saturation, without altering the real subject or styling.
    im = ImageEnhance.Color(im).enhance(0.92)
    im = ImageEnhance.Contrast(im).enhance(1.05)
    im = ImageEnhance.Brightness(im).enhance(0.97)
    im = im.convert("RGBA")
    W, H = im.size

    # Soft bottom shade for the name; a light right-side burn on the street
    # cover gives the off-white type a consistent ground.
    shade = Image.new("RGBA", im.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shade)
    for y in range(0, H):
        if y > H * 0.72:
            t = (y - H * 0.72) / (H * 0.28)
            sd.line([(0, y), (W, y)], fill=(8, 7, 6, int(120 * t)))
    if variant == "street":
        # Smooth right-side burn; starts early and eases in so there is no
        # vertical seam in the street behind the subject.
        grad = Image.new("L", (W, 1), 0)
        for x in range(W):
            t = max(0.0, (x - 180) / (W - 180))
            grad.putpixel((x, 0), int(78 * (t ** 1.6)))
        grad = grad.resize((W, H))
        dark = Image.new("RGBA", (W, H), (8, 7, 6, 0))
        dark.putalpha(grad)
        shade = Image.alpha_composite(shade, dark)
    im = Image.alpha_composite(im, shade)
    d = ImageDraw.Draw(im)

    # The thin inset rule of the reference cut through the subjects' arms and
    # torsos on these full-bleed snapshots, so it is intentionally omitted.

    # Masthead.
    mast = font(BOD_BLACK, 176)
    draw_tracked(d, (W / 2, 44), brand.upper(), mast, INK, tracking=1, anchor="c")

    # Issue line.
    small = font(SANS_B, 19)
    draw_tracked(d, (60, 264), "DEC 2026", font(SANS_B, 18), INK, tracking=3)
    draw_tracked(d, (W - 60, 264), "ISSUE 01", font(SANS_B, 18), INK, tracking=3, anchor="r")

    if variant == "classic":
        # Cover story set smaller and tighter to the left margin so it clears
        # the face and hair; dark ink sits on the warm beige wall.
        x = 44
        draw_tracked(d, (x, 512), "THE ART OF", font(BOD_BOLD, 38), INK, tracking=2)
        draw_tracked(d, (x, 560), "EFFORTLESS", font(BOD_BLACK, 50), INK, tracking=0)
        draw_tracked(d, (x, 626), "ELEGANCE", font(BOD_BLACK, 50), INK, tracking=0)
        # Bottom credit carries the feature name; the masthead carries the
        # brand. Keep both editable.
        draw_tracked(d, (x, 1302), name.upper(), font(BOD_REG, 66), OFFWHITE, tracking=6,
                     shadow=(1, 2, (0, 0, 0, 105), 4))
        # Clean tracked city line replaces the casual script that fought the
        # Didone type in the first pass.
        draw_tracked(d, (W - 60, 1352), "LAGOS · LONDON · NEW YORK", font(SANS_B, 16), OFFWHITE, tracking=3,
                     anchor="r", shadow=(1, 2, (0, 0, 0, 70), 3))
    else:
        # Right-hand story in the open road/sky space; off-white reads over
        # the graded-dark right side. One story plus one small tagline.
        x = 650
        draw_tracked(d, (x, 470), "A NEW", font(BOD_BLACK, 80), OFFWHITE, tracking=0,
                     shadow=(1, 2, (0, 0, 0, 85), 4))
        draw_tracked(d, (x, 566), "SEASON", font(BOD_BLACK, 80), OFFWHITE, tracking=0,
                     shadow=(1, 2, (0, 0, 0, 85), 4))
        draw_tracked(d, (x, 662), "IN MOTION", font(BOD_BOLD, 46), OFFWHITE, tracking=2,
                     shadow=(1, 2, (0, 0, 0, 85), 3))
        d.line([(x, 734), (W - 66, 734)], fill=(247, 242, 233, 190), width=3)
        draw_tracked(d, (x, 762), "THE ART OF", font(GARA, 27), OFFWHITE, tracking=2,
                     shadow=(1, 2, (0, 0, 0, 90), 3))
        draw_tracked(d, (x, 800), "EFFORTLESS ELEGANCE", font(GARA, 27), OFFWHITE, tracking=2,
                     shadow=(1, 2, (0, 0, 0, 90), 3))
        # Surname credit, bottom-left.
        draw_tracked(d, (66, 1302), name.upper(), font(BOD_REG, 66), OFFWHITE, tracking=6,
                     shadow=(1, 2, (0, 0, 0, 105), 4))
        # Clean tracked city line, bottom-right.
        draw_tracked(d, (W - 60, 1352), "LAGOS · LONDON · NEW YORK", font(SANS_B, 16), OFFWHITE, tracking=3,
                     anchor="r", shadow=(1, 2, (0, 0, 0, 70), 3))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    im.convert("RGB").save(out_path, "PNG")
    return out_path


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Build an editorial cover from a supplied portrait.")
    ap.add_argument("--photo", required=True, help="Portrait/photo path (use with permission).")
    ap.add_argument("--out", required=True, help="Output PNG path.")
    ap.add_argument("--brand", default="PRISM", help="Masthead/brand name.")
    ap.add_argument("--name", default="DEMO NAME", help="Cover credit/name.")
    ap.add_argument("--variant", choices=["classic", "street"], default="classic", help="Layout variant.")
    args = ap.parse_args()
    out = cover(Path(args.photo), Path(args.out), args.variant, args.brand, args.name)
    print(out)
