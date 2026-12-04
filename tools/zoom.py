# python3 tools/zoom.py in.png out.png scale x0,y0,x1,y1 [x0,y0,x1,y1 ...]  -> crops stacked vertically, nearest-neighbour
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB'); s = int(sys.argv[3]); crops = []
for a in sys.argv[4:]:
    x0, y0, x1, y1 = map(int, a.split(',')); crops.append(im.crop((x0, y0, x1, y1)).resize(((x1 - x0) * s, (y1 - y0) * s), Image.NEAREST))
W = max(c.width for c in crops); H = sum(c.height for c in crops) + 4 * (len(crops) - 1); out = Image.new('RGB', (W, H), (255, 0, 255)); y = 0
for c in crops: out.paste(c, (0, y)); y += c.height + 4
out.save(sys.argv[2])
