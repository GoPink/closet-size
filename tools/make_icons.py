"""앱 아이콘(PNG) 생성: 진한 배경 + 흰 티셔츠 실루엣. 외부 라이브러리 없이 동작."""
import struct, sys, zlib
from pathlib import Path

BG, FG = (31, 41, 55), (255, 255, 255)
# 0~1 좌표의 티셔츠 다각형
SHIRT = [(.36,.22),(.43,.22),(.5,.28),(.57,.22),(.64,.22),(.84,.36),(.76,.48),(.68,.43),
         (.68,.80),(.32,.80),(.32,.43),(.24,.48),(.16,.36)]

def inside(x, y, poly):
    c = False
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c

def png(size, path):
    rows = []
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            row += bytes(FG if inside((px + .5) / size, (py + .5) / size, SHIRT) else BG)
        rows.append(bytes(row))
    raw = zlib.compress(b''.join(rows), 9)
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) \
        + chunk(b'IDAT', raw) + chunk(b'IEND', b'')
    Path(path).write_bytes(data)

out = Path(sys.argv[1])
out.mkdir(exist_ok=True)
for s in (192, 512):
    png(s, out / f'icon-{s}.png')
print('ok')
