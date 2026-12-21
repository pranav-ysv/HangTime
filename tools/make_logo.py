"""Draws the HangTime logo files. Dev tool only (needs `pip install cairosvg`).

The mark: a ring of Cliff's rope, with rope hanging from the centre past the ring to a
weight. Same rope colours as cliff.svg. Run from the repo root: python3 tools/make_logo.py
"""
import math
from pathlib import Path

OUT, TAN, TWIST = "#3b2416", "#cfa66d", "#8a6438"   # rope outline, rope, rope twist (from cliff.svg)
WEIGHT = "#e0592a"                                     # between the light and dark accents, reads on both
ROOT = Path(__file__).resolve().parents[1]


def mark(detail=True):
    """The mark in a 160x160 box, no background."""
    cx, cy, r = 80, 68, 42
    p = [f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{OUT}" stroke-width="17"/>',
         f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{TAN}" stroke-width="12.5"/>']
    if detail:
        for k in range(20):
            a, b = math.radians(k * 18), math.radians(k * 18 + 9)
            p.append(f'<line x1="{cx + (r - 6) * math.cos(a):.1f}" y1="{cy + (r - 6) * math.sin(a):.1f}" '
                     f'x2="{cx + (r + 6) * math.cos(b):.1f}" y2="{cy + (r + 6) * math.sin(b):.1f}" '
                     f'stroke="{TWIST}" stroke-width="1.8" stroke-linecap="round"/>')
    p += [f'<rect x="72.5" y="{cy}" width="15" height="62" rx="7" fill="{OUT}"/>',
          f'<rect x="74.7" y="{cy}" width="10.6" height="60" rx="5" fill="{TAN}"/>']
    if detail:
        for y in range(cy + 6, cy + 56, 9):
            p.append(f'<line x1="75" y1="{y}" x2="85" y2="{y + 6}" stroke="{TWIST}" stroke-width="1.8" stroke-linecap="round"/>')
    p += [f'<circle cx="{cx}" cy="{cy}" r="6" fill="{OUT}"/>',
          f'<circle cx="{cx}" cy="{cy + 70}" r="13" fill="{WEIGHT}" stroke="{OUT}" stroke-width="2.5"/>']
    return "".join(p)


def svg(body, box="0 0 160 160"):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}">{body}</svg>'


def template():
    """Menu-bar icon: one colour (macOS tints it), simpler shapes."""
    return svg('<circle cx="80" cy="68" r="46" fill="none" stroke="#000" stroke-width="20"/>'
               '<line x1="80" y1="68" x2="80" y2="128" stroke="#000" stroke-width="18" stroke-linecap="round"/>'
               '<circle cx="80" cy="138" r="20" fill="#000"/>', "0 0 160 166")


def app_icon_png(size=1024):
    """macOS app icon: the mark on a warm-white rounded square, inset with a soft shadow (Big Sur grid)."""
    import io
    import cairosvg
    from PIL import Image, ImageFilter
    k = 1024 / 160 * 0.70                       # mark scale inside the 824-px tile
    tx, ty = 512 - 80 * k, 512 - 86 * k          # centre the mark's visual middle
    body = (f'<rect x="100" y="100" width="824" height="824" rx="185" fill="#fffaf3"/>'
            f'<rect x="100.5" y="100.5" width="823" height="823" rx="185" fill="none" stroke="#e6e0d6" stroke-width="2"/>'
            f'<g transform="translate({tx:.1f},{ty:.1f}) scale({k:.4f})">{mark()}</g>')
    art = Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg(body, "0 0 1024 1024").encode(),
                                                 output_width=1024, output_height=1024))).convert("RGBA")
    shadow = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    mask = Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg(
        '<rect x="100" y="112" width="824" height="824" rx="185" fill="#000"/>', "0 0 1024 1024").encode(),
        output_width=1024, output_height=1024))).getchannel("A").filter(ImageFilter.GaussianBlur(14))
    shadow.putalpha(mask.point(lambda a: a * 0.32))
    out = Image.alpha_composite(shadow, art)
    return out if size == 1024 else out.resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    import cairosvg
    static = ROOT / "cliffhanger/dashboard/static"
    (static / "logo.svg").write_text(svg(mark()) + "\n")
    (static / "logo-small.svg").write_text(svg(mark(detail=False)) + "\n")
    tile = svg('<rect width="160" height="160" rx="36" fill="#ffffff"/>' + mark())
    cairosvg.svg2png(bytestring=tile.encode(), write_to=str(ROOT / "docs/logo-512.png"), output_width=512)
    cairosvg.svg2png(bytestring=template().encode(), write_to=str(ROOT / "cliffhanger/assets/menubar.png"),
                     output_width=36, output_height=36)
    from PIL import Image                      # mark 144 dpi so macOS shows it at 18 points
    img = ROOT / "cliffhanger/assets/menubar.png"; Image.open(img).save(img, dpi=(144, 144))
    icon = app_icon_png()
    icon.save(ROOT / "cliffhanger/assets/HangTime.icns",
              append_images=[icon.resize((n, n), Image.LANCZOS) for n in (16, 32, 64, 128, 256, 512)])
    icon.resize((256, 256), Image.LANCZOS).save(ROOT / "docs/app-icon-256.png")
    print("logo files written")
