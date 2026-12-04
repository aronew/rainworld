# python3 -I tools/ratsheets.py <assets/rat dir> <scale> <HD spritesheet dir> [<HD spritesheet dir> ...]
# Rebuilds the rat's sheets at `scale` x the original 128x96 cell from the HD (4x) sheets, and lifts the fur to a pale, near-white coat
# so the rat reads against both fog and rock. Every animation in the manifest needs an HD sheet named [Rat_]<Anim>_<w>x<h>_<n>f.png.
import sys, os, json, glob
import numpy as np
from PIL import Image
out, S, hds = sys.argv[1], float(sys.argv[2]), sys.argv[3:]
man = json.load(open(os.path.join(out, 'manifest.json'))); ow, oh = man.get('base', man['frame']); man['base'] = [ow, oh]; fw, fh = round(ow * S), round(oh * S)

def pale(im):
    a = np.asarray(im.convert('RGBA')).astype(np.float32); rgb = a[..., :3]; l = rgb @ np.array([0.3, 0.59, 0.11], np.float32)
    rgb = l[..., None] + (rgb - l[..., None]) * 0.5                       # less of the brown
    t = np.clip((l - 40) / 85, 0, 1); gain = 1 + 0.66 * (t * t * (3 - 2 * t))   # lift the coat, leave the outline and the cap dark
    a[..., :3] = np.clip(rgb * gain[..., None], 0, 255); return Image.fromarray(a.astype(np.uint8), 'RGBA')

for name, d in man['anims'].items():
    n = d['frames']; old = os.path.join(out, d['sheet']); src = [f for hd in hds for pre in ('Rat_', '') for f in glob.glob(os.path.join(hd, f'{pre}{name}_*x*_{n}f.png'))]
    if not src: sys.exit('no HD sheet for ' + name)
    im = Image.open(src[0]).convert('RGBA'); cw = im.width // n; sheet = Image.new('RGBA', (fw * n, fh), (0, 0, 0, 0))
    for i in range(n): sheet.paste(im.crop((i * cw, 0, (i + 1) * cw, im.height)).resize((fw, fh), Image.LANCZOS), (i * fw, 0))
    new = f'Rat_{name}_{fw}x{fh}_{n}f.png'; pale(sheet).save(os.path.join(out, new), optimize=True)
    if new != d['sheet'] and os.path.exists(old): os.remove(old)
    d['sheet'] = new
man['frame'] = [fw, fh]; man['pivot'] = [round(man.get('basePivot', man['pivot'])[0] * S), round(man.get('basePivot', man['pivot'])[1] * S)]
if 'basePivot' not in man: man['basePivot'] = [round(man['pivot'][0] / S), round(man['pivot'][1] / S)]
man['scale'] = S; json.dump(man, open(os.path.join(out, 'manifest.json'), 'w'))
