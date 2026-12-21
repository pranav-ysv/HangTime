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
    print("logo files written")
