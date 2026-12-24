"""Draws every SoftBloodBridge logo file from one description. Run: python3 brand-assets/source/build.py
Needs: pip install fonttools brotli shapely, and the commands rsvg-convert and convert (ImageMagick)."""
import math, subprocess, sys
from pathlib import Path
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'brand-assets'
RED, INK, WHITE, NAVY = '#d93045', '#0d1c2f', '#ffffff', '#0e1f33'
f = lambda v: f'{v:.3f}'.rstrip('0').rstrip('.')


def symbol(small=False):
    """A red cell (a disc of 64 units). The bridge is cut out of it, so the logo works on any background."""
    R = 32
    deck, line, post = (8, 6.6, 0) if small else (5, 5, 3.6)
    top = 40            # upper edge of the deck
    side = lambda y: math.sqrt(R * R - (y - 32) ** 2)
    a, b = side(top), side(top + deck)
    ro = 22.6
    ri = ro - line
    # The cell above the deck, minus the arch opening.
    upper = (f'M{f(32 - a)} {f(top)}A32 32 0 1 1 {f(32 + a)} {f(top)}H{f(32 + ro)}A{f(ro)} {f(ro)} 0 0 0 {f(32 - ro)} {f(top)}Z')
    lower = f'M{f(32 - b)} {f(top + deck)}A32 32 0 0 0 {f(32 + b)} {f(top + deck)}Z'
    # Openings between the hangers are solid red panes.
    xs = [32 - ri]
    for x in ([] if small else [22.2, 32, 41.8]): xs += [x - post / 2, x + post / 2]
    xs.append(32 + ri)
    if small: xs = [32 - ri, 32 - 4, 32 + 4, 32 + ri]
    panes = ''
    for l, r in zip(xs[::2], xs[1::2]):
        h = lambda x: top - math.sqrt(max(0, ri * ri - (x - 32) ** 2))
        panes += f'M{f(l)} {f(top)}V{f(h(l))}A{f(ri)} {f(ri)} 0 0 1 {f(r)} {f(h(r))}V{f(top)}Z'
    return upper + panes + lower


font = instancer.instantiateVariableFont(TTFont(ROOT / 'desktop-app/node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2'), {'wght': 680, 'wdth': 122})
glyphs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm


def words(text, size, x, y, track=-0.022):
    """Outlines of a line of text. Returns the path and its right edge."""
    pen, at, s = SVGPathPen(glyphs, ntos=f), x, size / upm
    for ch in text:
        g = glyphs[cmap[ord(ch)]]
        g.draw(TransformPen(pen, (s, 0, 0, -s, at, y)))
        at += g.width * s + track * size
    b = BoundsPen(glyphs); glyphs[cmap[ord(text[-1])]].draw(b)
    g = glyphs[cmap[ord(text[-1])]]
    return pen.getCommands(), at - track * size - (g.width - b.bounds[2]) * s


def svg(w, h, body, title='SoftBloodBridge'):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {f(w)} {f(h)}" role="img" aria-label="{title}"><title>{title}</title>{body}</svg>\n'


def horizontal(mark, ink):
    p, right = words('SoftBloodBridge', 39, 80, 46)
    return right, 64, f'<path fill="{mark}" d="{symbol()}"/><path fill="{ink}" d="{p}"/>'


def compact(mark, ink):
    a, r1 = words('SoftBlood', 33, 80, 29); b, r2 = words('Bridge', 33, 80, 60.4)
    return max(r1, r2), 70, f'<path fill="{mark}" d="{symbol()}"/><path fill="{ink}" d="{a}{b}"/>'


def vertical(mark, ink):
    p, right = words('SoftBloodBridge', 39, 0, 0)
    w = right
    q, _ = words('SoftBloodBridge', 39, 0, 145)
    return w, 157, f'<g transform="translate({f(w / 2 - 48)} 0) scale(1.5)"><path fill="{mark}" d="{symbol()}"/></g><path fill="{ink}" d="{q}"/>'


def mark_only(mark, _): return 64, 64, f'<path fill="{mark}" d="{symbol()}"/>'
def wordmark(_, ink):
    p, right = words('SoftBloodBridge', 39, 0, 32)
    return right, 44, f'<path fill="{ink}" d="{p}"/>'


def run(*c): subprocess.run([str(x) for x in c], check=True)
def png(src, dst, width): run('rsvg-convert', '-w', width, src, '-o', dst)


def main():
    for d in ('svg', 'png', 'icons', 'social'): (OUT / d).mkdir(exist_ok=True)
    kinds = {'logo-horizontal': (horizontal, 1600), 'logo-compact': (compact, 1000), 'logo-vertical': (vertical, 1200), 'symbol': (mark_only, 1024), 'wordmark': (wordmark, 1400)}
    colours = {'color': (RED, INK), 'on-dark': (RED, WHITE), 'black': ('#000000', '#000000'), 'white': (WHITE, WHITE)}
    for kind, (make, width) in kinds.items():
        for name, c in colours.items():
            if kind == 'symbol' and name == 'on-dark': continue
            if kind == 'wordmark' and name in ('color', 'on-dark'): c = (c[1], c[1])
            w, h, body = make(*c)
            s = OUT / 'svg' / f'{kind}-{name}.svg'
            s.write_text(svg(w, h, body)); png(s, OUT / 'png' / f'{kind}-{name}.png', width)
    small = OUT / 'svg' / 'symbol-small.svg'
    small.write_text(svg(64, 64, f'<path fill="{RED}" d="{symbol(True)}"/>'))
    # Windows and browser icons. A pale disc sits behind the bridge, so it stays white on any taskbar.
    icon = lambda s: svg(64, 64, f'<circle cx="32" cy="32" r="31.4" fill="{WHITE}"/><path fill="{RED}" d="{symbol(s)}"/>')
    (OUT / 'icons' / 'icon.svg').write_text(icon(False)); (OUT / 'icons' / 'icon-small.svg').write_text(icon(True))
    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    for n in sizes: png(OUT / 'icons' / ('icon-small.svg' if n <= 32 else 'icon.svg'), OUT / 'icons' / f'icon-{n}.png', n)
    png(OUT / 'icons' / 'icon.svg', OUT / 'icons' / 'icon-512.png', 512)
    run('convert', *[OUT / 'icons' / f'icon-{n}.png' for n in sizes], OUT / 'icons' / 'softbloodbridge.ico')
    run('convert', *[OUT / 'icons' / f'icon-{n}.png' for n in (16, 32, 48)], OUT / 'icons' / 'favicon.ico')
    app = ROOT / 'desktop-app'
    # Installer pictures at twice the classic size, so they stay sharp on scaled screens.
    cells, tmp = app / 'public/cells.webp', OUT / 'icons' / '_tmp.png'
    png(OUT / 'icons' / 'icon.svg', tmp, 150)
    run('convert', cells, '-resize', 'x900', '-gravity', 'southeast', '-crop', '328x628+60+0', '+repage', '-gravity', 'north', '(', '-size', '328x215', 'xc:#0e1f33', '-size', '328x230', 'gradient:#0e1f33-#0e1f3300', '-append', ')', '-composite',
        tmp, '-geometry', '+0+56', '-composite', '-type', 'TrueColor', 'BMP3:' + str(app / 'installer/side.bmp'))
    png(OUT / 'svg' / 'logo-horizontal-color.svg', tmp, 270)
    run('convert', '-size', '300x114', 'xc:white', '-gravity', 'center', tmp, '-composite', '-type', 'TrueColor', 'BMP3:' + str(app / 'installer/header.bmp'))
    tmp.unlink()
    # The picture that appears when someone shares a link.
    p, right = words('SoftBloodBridge', 74, 0, 0)
    base = OUT / 'social' / '_text.svg'
    base.write_text(svg(1200, 630, f'<g transform="translate(80 92) scale(1.9)"><circle cx="32" cy="32" r="31.4" fill="{WHITE}"/><path fill="{RED}" d="{symbol()}"/></g>'
        + f'<path fill="{WHITE}" transform="translate(80 372)" d="{p}"/>' + f'<path fill="#c6d2e0" d="{words("Blood bank software for Windows.", 30, 82, 440, -0.005)[0]}{words("Free, open source, works offline.", 30, 82, 484, -0.005)[0]}"/>'))
    png(base, tmp, 1200)
    run('convert', cells, '-resize', '1200x630^', '-gravity', 'east', '-extent', '1200x630', '(', '-size', '630x1200', 'gradient:#0e1f33-#0e1f3300', '-rotate', '-90', ')', '-gravity', 'center', '-composite', tmp, '-composite', '-quality', '90', OUT / 'social' / 'social-1200x630.png')
    tmp.unlink(); base.unlink()
    # The copies that the projects use.
    run('cp', OUT / 'icons' / 'softbloodbridge.ico', app / 'src-tauri/icons/icon.ico'); run('cp', OUT / 'icons' / 'icon-512.png', app / 'src-tauri/icons/icon.png')
    run('cp', OUT / 'icons' / 'icon-small.svg', app / 'public/favicon.svg')
    (app / 'src/components/logo-path.ts').write_text(f"/** Written by brand-assets/source/build.py. */\nexport const SYMBOL = '{symbol()}';\n")


if __name__ == '__main__': sys.exit(main())
