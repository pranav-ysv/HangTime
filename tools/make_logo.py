"""Draws the HangTime logo files. Dev tool only (needs `pip install cairosvg pillow`).

The mark: a chunky lowercase "h" whose right leg stops short, with an orange dot hanging
below it. Cream on a deep-grey tile, like the dashboard's dark mode.
Run from the repo root: python3 tools/make_logo.py
"""
from pathlib import Path

INK, TILE, EDGE = "#f3efe9", "#232323", "#3a3a3a"   # cream line, deep-grey tile, tile edge
DOT = "#e0592a"                                      # between the light and dark accents, reads on both
ROOT = Path(__file__).resolve().parents[1]


def mark(ink=INK):
    """The mark in a 160x160 box, no background."""
    return (f'<path d="M58 40 V122 M58 88 Q58 68 82 68 Q104 68 104 90 V100" fill="none" stroke="{ink}" '
            f'stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>'
            f'<circle cx="104" cy="118" r="15" fill="{DOT}"/>')


def svg(body, box="0 0 160 160"):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}">{body}</svg>'


def tile():
    """The mark on its rounded tile (used in the app, the README and as the favicon)."""
    return svg(f'<rect x="1" y="1" width="158" height="158" rx="36" fill="{TILE}" stroke="{EDGE}" stroke-width="2"/>'
               + mark())


def template():
    """Menu-bar icon: black only (macOS tints it to match the menu bar), slightly bolder."""
    return svg('<path d="M50 30 V130 M50 88 Q50 62 80 62 Q108 62 108 90 V98" fill="none" stroke="#000" '
               'stroke-width="24" stroke-linecap="round" stroke-linejoin="round"/>'
               '<circle cx="108" cy="122" r="19" fill="#000"/>')


def app_icon_png(size=1024):
    """macOS app icon: the mark on a deep-grey rounded square, inset with a soft shadow (Big Sur grid)."""
    import io
    import cairosvg
    from PIL import Image, ImageFilter
    k = 824 / 160                                 # the tile fills the 824-px icon square
    body = (f'<rect x="100" y="100" width="824" height="824" rx="185" fill="{TILE}"/>'
            f'<rect x="101" y="101" width="822" height="822" rx="184" fill="none" stroke="{EDGE}" stroke-width="2"/>'
            f'<g transform="translate(100,100) scale({k:.4f})">{mark()}</g>')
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
    from PIL import Image
    static = ROOT / "cliffhanger/dashboard/static"
    (static / "logo.svg").write_text(tile() + "\n")
    (static / "logo-small.svg").write_text(tile() + "\n")
    cairosvg.svg2png(bytestring=tile().encode(), write_to=str(ROOT / "docs/logo-512.png"), output_width=512)
    menubar = ROOT / "cliffhanger/assets/menubar.png"
    cairosvg.svg2png(bytestring=template().encode(), write_to=str(menubar), output_width=36, output_height=36)
    Image.open(menubar).save(menubar, dpi=(144, 144))      # 144 dpi, so macOS shows it at 18 points
    icon = app_icon_png()
    icon.save(ROOT / "cliffhanger/assets/HangTime.icns",
              append_images=[icon.resize((n, n), Image.LANCZOS) for n in (16, 32, 64, 128, 256, 512)])
    icon.resize((256, 256), Image.LANCZOS).save(ROOT / "docs/app-icon-256.png")
    print("logo files written")
