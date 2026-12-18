"""The ski area in the app's painted Trail map look, seen from the hero camera.

The app paints its trail map (map_4096.jpg) from lidar and tree cover
(pipeline/bake_trailmap.py). Here that picture is draped on the terrain and
drawn from the same camera as the lidar lines, as a point splat: every 5 m
ground cell is projected and painted far to near, so nearer ground covers
farther ground. The painted area is the app's own map area (meta.json), so
the hero shows what the app shows; it fades into the lidar lines over the
last FADE_M meters at its edges. Ground outside it still writes, fully
transparent, so a nearer ridge hides painted ground behind it.
"""
import base64, io
import numpy as np
from PIL import Image, ImageFilter

SCALE = 2          # raster pixels per SVG unit, for crisp edges
STEP = 5.0         # ground cell in meters: steep faces toward the camera
                   # spread cells apart on screen, so they must be small

def bilinear(dem, b, cell, e, n):
    """Elevation at UTM points by bilinear interpolation on the wide grid."""
    c = (e - b.left) / cell - 0.5; r = (b.top - n) / cell - 0.5
    c0 = np.clip(np.floor(c).astype(int), 0, dem.shape[1] - 2); r0 = np.clip(np.floor(r).astype(int), 0, dem.shape[0] - 2)
    fc = np.clip(c - c0, 0, 1); fr = np.clip(r - r0, 0, 1)
    top = dem[r0, c0] * (1 - fc) + dem[r0, c0 + 1] * fc
    bot = dem[r0 + 1, c0] * (1 - fc) + dem[r0 + 1, c0 + 1] * fc
    return top * (1 - fr) + bot * fr

FADE_M = 1500.0    # the painted map fades out over this much ground at its edges
NEAR_D = 1.2       # how far past the nearest lidar line (d = 1) the painting runs

def smooth(t):
    """Smoothstep of t clipped to 0..1."""
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)

def edge_fade(me, mn, meta):
    """1 inside the app's map area, easing to 0 at its border over FADE_M,
    from map meters east and north of its south-west corner."""
    edge = np.minimum.reduce([me, meta["width"] - me, mn, meta["height"] - mn])
    return smooth(edge / FADE_M)

FOOT_SIGMA = 22    # raster pixels; the foot of the painting fades over about twice this

def foot_fade(alpha, sigma=FOOT_SIGMA):
    """How much of the painting to keep at each pixel so its lower edge
    fades into the snow under it: 0 on the lowest painted pixel of each
    column, easing to 1 about two sigma further in.

    The painting stops where nearer ground outside the app's map hides it,
    and that ground is plain white (the lidar lines stop short of it). Cut
    hard, the edge read as a missing picture (review, 2026-12-17); faded,
    it reads as snow. Only the lower edge fades: ridges against the sky
    keep their line.

    alpha is the layer's alpha, 0..255, rows top to bottom. Returns floats
    0..1 of the same shape. A column with nothing painted is left alone.
    """
    solid = np.asarray(alpha) > 128
    h = solid.shape[0]
    # The lowest painted row of each column, or h (below the picture, so
    # nothing counts as under it) where the column is empty.
    lowest = np.where(solid.any(axis=0), h - 1 - np.argmax(solid[::-1], axis=0), h)
    under = np.arange(h)[:, None] > lowest[None, :]
    # Blurring "under" gives one half on the edge and nothing two sigma
    # inside, whatever way the edge runs, so the fade follows a slanted
    # edge as well as a level one.
    spread = np.asarray(Image.fromarray((under * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(sigma)), float) / 255
    return smooth(1 - 2 * spread)

def painted_layer(screen, dem, b, cell, meta, W, H, texture_path):
    """Returns an SVG <image> of the painted map area, cropped to what shows."""
    tex = np.asarray(Image.open(texture_path).convert("RGB"))
    th, tw = tex.shape[:2]
    # The map area and a margin around it: only ground there, or in front
    # of it, can show or hide painted ground.
    es = np.arange(meta["e0"] - 500, meta["e0"] + meta["width"], STEP)
    ns = np.arange(meta["n0"] - 1000, meta["n0"] + meta["height"] + 1000, STEP)
    E, N = np.meshgrid(es, ns)
    E = E.ravel(); N = N.ravel()
    Z = bilinear(dem, b, cell, E, N)
    x, y, d = screen(E, N, Z)
    me, mn = E - meta["e0"], N - meta["n0"]
    inside = (me >= 0) & (me < meta["width"]) & (mn >= 0) & (mn < meta["height"])
    alpha = np.zeros(E.shape)
    # Outside the map, white: the lidar's snow fill, so the faded edge
    # and the blurred alpha below never bring in a dark fringe.
    rgb = np.full((E.size, 3), 255, np.uint8)
    alpha[inside] = edge_fade(me[inside], mn[inside], meta)
    ti = np.clip(((meta["height"] - mn[inside]) / meta["height"] * th).astype(int), 0, th - 1)
    tj = np.clip((me[inside] / meta["width"] * tw).astype(int), 0, tw - 1)
    rgb[inside] = tex[ti, tj]
    # The lidar lines end at d = 1, but the painting runs on a little past
    # them (to NEAR_D), so ground in front of the last line, Eagle Lodge
    # among it, is painted too; it fades out there. Ground behind the
    # farthest line is dropped.
    alpha *= smooth((NEAR_D - d) / 0.08)
    keep = (d >= 0) & (d <= NEAR_D)
    x, y, d, alpha, rgb = x[keep], y[keep], d[keep], alpha[keep], rgb[keep]
    # Far to near, so nearer cells are written last and win.
    order = np.argsort(d, kind="stable")
    X = np.round(x[order] * SCALE).astype(int); Y = np.round(y[order] * SCALE).astype(int)
    A = (alpha[order] * 255).astype(np.uint8); C = rgb[order]
    out = np.zeros((H * SCALE, W * SCALE, 4), np.uint8)
    # A 3x3 splat per cell closes the gaps between projected points.
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            xx, yy = X + dx, Y + dy
            ok = (xx >= 0) & (xx < W * SCALE) & (yy >= 0) & (yy < H * SCALE)
            out[yy[ok], xx[ok], :3] = C[ok]
            out[yy[ok], xx[ok], 3] = A[ok]
    # At a grazing angle a pixel's nearest cell alternates between masked
    # and unmasked ground, which leaves fine stripes in the alpha. Every
    # pixel written already holds the right color, so smoothing the alpha
    # on screen removes the stripes without blurring the painting. Pixels
    # never written (sky) stay out: they are zeroed again after the blur.
    written = np.zeros(out.shape[:2], bool)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            xx, yy = X + dx, Y + dy
            ok = (xx >= 0) & (xx < W * SCALE) & (yy >= 0) & (yy < H * SCALE)
            written[yy[ok], xx[ok]] = True
    soft = np.asarray(Image.fromarray(out[:, :, 3]).filter(ImageFilter.GaussianBlur(2.2)), float)
    out[:, :, 3] = np.where(written, np.clip(soft * 1.15, 0, 255), 0).astype(np.uint8)
    # The foot of the painting fades into the snow in front of it.
    out[:, :, 3] = (out[:, :, 3] * foot_fade(out[:, :, 3])).astype(np.uint8)
    ys, xs = np.nonzero(out[:, :, 3] > 3)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    crop = Image.fromarray(out[y0:y1, x0:x1], "RGBA")
    buf = io.BytesIO(); crop.save(buf, "WEBP", quality=80, method=6)
    data = base64.b64encode(buf.getvalue()).decode()
    print(f"painted layer {crop.size[0]}x{crop.size[1]} px, {len(buf.getvalue())//1024} KB")
    return (f'<image x="{x0/SCALE:.1f}" y="{y0/SCALE:.1f}" width="{(x1-x0)/SCALE:.1f}" height="{(y1-y0)/SCALE:.1f}" '
            f'preserveAspectRatio="none" href="data:image/webp;base64,{data}"/>')


if __name__ == "__main__":
    # python3 painted.py foot <in.webp> <out.webp>: apply foot_fade to a
    # layer that was rendered before the fade existed. Run it once only: a
    # second pass would move the edge further in. A fresh render.py run
    # fades the foot itself and needs none of this.
    import sys
    if len(sys.argv) == 4 and sys.argv[1] == "foot":
        layer = np.array(Image.open(sys.argv[2]).convert("RGBA"))
        layer[:, :, 3] = (layer[:, :, 3] * foot_fade(layer[:, :, 3])).astype(np.uint8)
        Image.fromarray(layer, "RGBA").save(sys.argv[3], "WEBP", quality=86, method=6)
        print("faded the foot of", sys.argv[2], "into", sys.argv[3])
    else:
        sys.exit("usage: python3 painted.py foot <in.webp> <out.webp>")
