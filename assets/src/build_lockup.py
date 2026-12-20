"""Builds the getPbiWright product lockup: parent getDataWright logo + divider + label (BRAND.md section 2).
Run with the brand tools folder on sys.path: python build_lockup.py <brand_dir> <out_dir>"""
import re, sys
brand, out = sys.argv[1], sys.argv[2]
sys.path.insert(0, brand + '/tools')
from gdw_text import outline, vmetrics

LABEL = 'getPbiWright'
for mode, label_fill, rule_fill in (('light', '#3c3c43', '#c9c9d1'), ('dark', '#f4f4f6', '#2a2c35')):
    svg = open(f'{brand}/logos/svg/gdw-logo-primary-{mode}.svg', encoding='utf8').read()
    vb = [float(v) for v in re.search(r'viewBox="([^"]+)"', svg).group(1).split()]
    inner = re.search(r'<title>.*?</title>(.*)</svg>', svg, re.S).group(1)
    x0, y0, w, h = vb
    m = vmetrics(500)
    gap = 0.35 * h
    rule_x = x0 + w + gap
    scale = 0.55 * h / 1000 * 1.0            # label height = 55% of logo height (em box)
    baseline = y0 + h * 0.5 + (m['cap'] * scale) / 2 - h * 0.04
    d, adv, _ = outline(LABEL, 500, x0=rule_x + gap, scale=scale, y0=baseline)
    total_w = (rule_x + gap + adv) - x0
    vbox = f'{x0} {y0} {total_w:.1f} {h}'
    out_svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vbox}" width="{total_w/10:.1f}" height="{h/10:.1f}" role="img" aria-label="getDataWright getPbiWright">'
               f'<title>getDataWright getPbiWright</title>{inner}'
               f'<rect x="{rule_x:.1f}" y="{y0 + h*0.1:.1f}" width="{h*0.012:.1f}" height="{h*0.8:.1f}" fill="{rule_fill}"/>'
               f'<path d="{d}" fill="{label_fill}"/></svg>')
    open(f'{out}/logo-{mode}.svg', 'w', encoding='utf8').write(out_svg)
print('ok')
