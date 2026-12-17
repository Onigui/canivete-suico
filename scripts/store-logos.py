"""Gera os logotipos da listagem da Microsoft Store (loja/logotipos)."""
import math, os, cairocffi as cairo
OUT = os.path.join(os.path.dirname(__file__), '..', 'loja', 'logotipos')
BG = (0x1d/255, 0x1f/255, 0x24/255)
RED = (0xd9/255, 0x31/255, 0x27/255)
YEL = (0xf7/255, 0xc9/255, 0x48/255)

def icon(cr, cx, cy, size):
    s = size / 512.0
    cr.save(); cr.translate(cx, cy); cr.scale(s, s)
    cr.set_source_rgb(*YEL); cr.set_line_cap(cairo.LINE_CAP_BUTT)
    for i in range(16):
        a = math.radians(i * 22.5 - 90)
        r0, r1, w = (183, 252, 17) if i % 2 == 0 else (192, 224, 17)
        cr.set_line_width(w)
        cr.move_to(math.cos(a) * r0, math.sin(a) * r0); cr.line_to(math.cos(a) * r1, math.sin(a) * r1); cr.stroke()
    cr.set_source_rgb(*RED); cr.arc(0, 0, 170, 0, 2 * math.pi); cr.fill()
    cr.set_source_rgb(1, 1, 1)
    cr.rectangle(-36, -108, 72, 216); cr.fill(); cr.rectangle(-108, -36, 216, 72); cr.fill()
    cr.restore()

def background(cr, w, h):
    g = cairo.RadialGradient(w / 2, h * 0.38, 0, w / 2, h * 0.38, max(w, h) * 0.75)
    g.add_color_stop_rgb(0, 0.17, 0.18, 0.22); g.add_color_stop_rgb(1, *BG)
    cr.set_source(g); cr.paint()

def text(cr, txt, cx, y, size, rgb, weight=cairo.FONT_WEIGHT_BOLD):
    cr.select_font_face('Inter', cairo.FONT_SLANT_NORMAL, weight); cr.set_font_size(size)
    e = cr.text_extents(txt); cr.set_source_rgb(*rgb)
    cr.move_to(cx - e[4] / 2, y); cr.show_text(txt)

def save(name, w, h, draw):
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, h); cr = cairo.Context(surf)
    draw(cr, w, h); surf.write_to_png(os.path.join(OUT, name)); print(name, w, h)

def poster(cr, w, h):
    background(cr, w, h); icon(cr, w / 2, h * 0.38, w * 0.66)
    text(cr, 'Canivete Suíço', w / 2, h * 0.75, w * 0.105, (1, 1, 1))
    text(cr, 'Suas ferramentas sempre à mão', w / 2, h * 0.81, w * 0.042, (0.75, 0.77, 0.8), cairo.FONT_WEIGHT_NORMAL)

def box(cr, w, h):
    background(cr, w, h); icon(cr, w / 2, h * 0.42, w * 0.58)
    text(cr, 'Canivete Suíço', w / 2, h * 0.86, w * 0.085, (1, 1, 1))

def tile(cr, w, h):
    cr.set_source_rgb(*BG); cr.paint(); icon(cr, w / 2, h / 2, w * (0.8 if w > 100 else 0.9))

os.makedirs(OUT, exist_ok=True)
save('cartaz-9x16-1440x2160.png', 1440, 2160, poster)
save('caixa-1x1-2160x2160.png', 2160, 2160, box)
for n in (300, 150, 71):
    save(f'mosaico-{n}x{n}.png', n, n, tile)
