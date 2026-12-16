"""Generate the 말씀컷 home-screen artwork. Requires Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
S = 4
BG, GREEN, GOLD = '#f8edd7', '#16482e', '#c89628'
im = Image.new('RGB', (1024*S, 1024*S), BG)
d = ImageDraw.Draw(im)
def box(coords):
    return tuple(round(v*S) for v in coords)
def rounded(coords, radius, color):
    d.rounded_rectangle(box(coords), radius=radius*S, fill=color)
def curve(start, segments, color):
    points = [start]
    p = start
    for a,b,c in segments:
        for i in range(1,41):
            t=i/40; u=1-t
            points.append((u**3*p[0]+3*u*u*t*a[0]+3*u*t*t*b[0]+t**3*c[0],
                           u**3*p[1]+3*u*u*t*a[1]+3*u*t*t*b[1]+t**3*c[1]))
        p=c
    d.polygon([(round(x*S),round(y*S)) for x,y in points],fill=color)
for x,h in [(355,68),(433,120),(512,184),(591,120),(669,68)]:
    rounded((x-19,322-h/2,x+19,322+h/2),19,GOLD)
# The cover and page outlines are drawn as mirrored curves.
curve((190,500), [((300,460),(424,482),(512,584)),((600,482),(724,460),(834,500)),
 ((846,505),(852,516),(852,534)),((852,610),(852,711),(852,784)),
 ((714,730),(607,764),(512,852)),((417,764),(310,730),(172,784)),
 ((172,710),(172,610),(172,534)),((172,516),(178,505),(190,500))],GREEN)
curve((213,530), [((327,499),(432,531),(495,612)),((495,679),(495,731),(495,780)),
 ((410,716),(316,693),(213,725)),((213,657),(213,590),(213,530))],BG)
curve((811,530), [((697,499),(592,531),(529,612)),((529,679),(529,731),(529,780)),
 ((614,716),(708,693),(811,725)),((811,657),(811,590),(811,530))],BG)
out=ROOT/'icons'; out.mkdir(exist_ok=True)
for size,name in [(180,'apple-touch-icon.png'),(192,'icon-192.png'),(512,'icon-512.png')]:
    im.resize((size,size),Image.Resampling.LANCZOS).save(out/name,optimize=True)
# Keep artwork within the safe circle for adaptive launcher masks.
maskable = Image.new('RGB', (512, 512), BG)
art = im.resize((448, 448), Image.Resampling.LANCZOS)
maskable.paste(art, (32, 32))
maskable.save(out/'icon-maskable-512.png', optimize=True)
