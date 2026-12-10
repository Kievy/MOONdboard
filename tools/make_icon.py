"""Gera icons/icon.png (512) e icons/icon.ico (16–256) do MOONdboard.

Sem dependências: desenha uma lua crescente num squircle escuro, com
supersampling para antialias, e escreve PNG/ICO manualmente.
Uso:  python tools/make_icon.py
"""
import math, os, struct, zlib

OUT = os.path.join(os.path.dirname(__file__), "..", "icons")


def squircle(nx, ny, n=5.0):
    return abs(nx) ** n + abs(ny) ** n <= 1.0


def sample(u, v):
    """u,v em [0,1]. Retorna (r,g,b,a) float."""
    nx, ny = u * 2 - 1, v * 2 - 1
    if not squircle(nx / 0.94, ny / 0.94):
        return (0, 0, 0, 0)
    # fundo: gradiente noturno
    t = v
    bg = (22 + 18 * (1 - t), 22 + 10 * (1 - t), 46 + 40 * (1 - t))
    # lua crescente
    cx, cy, r = 0.0, 0.0, 0.50
    in_moon = (nx - cx) ** 2 + (ny - cy) ** 2 <= r * r
    in_cut = (nx - 0.24) ** 2 + (ny + 0.18) ** 2 <= (r * 0.86) ** 2
    if in_moon and not in_cut:
        k = 0.5 + 0.5 * (-(nx + ny) / 1.4)
        return (236 + 19 * k, 232 + 18 * k, 255, 255)
    # estrelinha
    sx, sy = 0.42, -0.40
    d = abs(nx - sx) + abs(ny - sy)
    if d < 0.07 or ((abs(nx - sx) < 0.012 or abs(ny - sy) < 0.012) and d < 0.14):
        return (255, 255, 255, 255)
    return (*bg, 255)


def render(size, ss=4):
    rows = []
    for y in range(size):
        row = bytearray()
        for x in range(size):
            acc = [0.0, 0.0, 0.0, 0.0]
            for j in range(ss):
                for i in range(ss):
                    r, g, b, a = sample((x + (i + 0.5) / ss) / size, (y + (j + 0.5) / ss) / size)
                    acc[0] += r * a; acc[1] += g * a; acc[2] += b * a; acc[3] += a
            n = ss * ss
            a = acc[3] / n
            if a > 0:
                row += bytes((int(acc[0] / acc[3]), int(acc[1] / acc[3]), int(acc[2] / acc[3]), int(a)))
            else:
                row += b"\0\0\0\0"
        rows.append(bytes(row))
    return rows


def png(rows, size):
    raw = b"".join(b"\0" + r for r in rows)
    def chunk(t, d):
        c = t + d
        return struct.pack(">I", len(d)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def ico(pngs):
    header = struct.pack("<HHH", 0, 1, len(pngs))
    offset = 6 + 16 * len(pngs)
    entries, data = b"", b""
    for size, blob in pngs:
        s = 0 if size >= 256 else size
        entries += struct.pack("<BBBBHHII", s, s, 0, 0, 1, 32, len(blob), offset + len(data))
        data += blob
    return header + entries + data


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    big = 512
    with open(os.path.join(OUT, "icon.png"), "wb") as f:
        f.write(png(render(big, 2), big))
    sizes = [16, 24, 32, 48, 64, 128, 256]
    with open(os.path.join(OUT, "icon.ico"), "wb") as f:
        f.write(ico([(s, png(render(s, 4 if s <= 64 else 2), s)) for s in sizes]))
    print("ok")
