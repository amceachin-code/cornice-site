"""The getcornice.com hero art: Mammoth Mountain in the app's painted Trail
map look, the Ritter Range behind it in lidar lines, and the route the app
finds from the top of Chair 22 to the nearest lodge. See README.md.

Terrain: wide.tif, a 3DEP grid in UTM 11N (rows north to south), from
fetch_dem.py. Runs, lifts and the painted map: the app's data in a
mammoth-3d checkout (MAMMOTH_3D), in map meters east/north of the Mammoth
grid's south-west corner (meta.json e0/n0). The route: ways.json, from
ways.mjs.

Each scan line is one line of terrain across the view (constant depth u),
drawn far to near with white under it, so nearer ridges hide what is
behind them. Runs and lifts are draped on the same projection and a
per-column horizon from nearer lines hides the parts behind a ridge.

Writes lines.svg, paint.webp and runs.svg to the site's assets/img/hero,
and prints the numbers style.css needs (the painted box and the labels).
"""
import json, os, numpy as np, rasterio

HERE = os.path.dirname(os.path.abspath(__file__))
MAMMOTH_3D = os.environ.get("MAMMOTH_3D", os.path.join(HERE, "..", "..", "..", "mammoth-3d"))
OUT = os.path.join(HERE, "..", "..", "assets", "img", "hero")

W, H = 1440, 620
INK, SNOW, CORAL = "#1e2733", "#ffffff", "#c2481f"
HAZE = (0x9a, 0xac, 0xbf)  # far ridges fade toward a pale blue-grey
RUN_COLOR = {"easy": "#2f8f5b", "intermediate": "#2f62c8", "advanced": INK, "expert": INK, "unknown": "#8a94a0"}
DATA = os.path.join(MAMMOTH_3D, "web", "public", "data", "mammoth") + os.sep

with rasterio.open(os.path.join(HERE, "wide.tif")) as src:
    dem = src.read(1).astype(float)
    b = src.bounds
rows, cols = dem.shape
cell = (b.right - b.left) / cols
meta = json.load(open(DATA + "meta.json"))
runs_data = json.load(open(DATA + "runs.json"))

# Camera. The view is turned TURN_DEG clockwise from looking due west, as
# if the mountain sat on a turntable: Mammoth's north face (Main Lodge,
# Canyon) swings toward the camera. Ground is measured from PIVOT (the
# summit) along u, toward the camera, and v, to the right on screen.
PIVOT = (320645.0, 4166775.0)
TURN_DEG = 20.0
_c, _s = np.cos(np.radians(TURN_DEG)), np.sin(np.radians(TURN_DEG))
U_FAR, U_NEAR = -13000.0, 2600.0     # depth of the farthest and nearest lines
lo, hi = 1900, dem.max()

def to_uv(e, n):
    """UTM to camera ground coordinates (u toward the camera, v right)."""
    de, dn = e - PIVOT[0], n - PIVOT[1]
    return de * _c + dn * _s, -de * _s + dn * _c

def from_uv(u, v):
    """Camera ground coordinates back to UTM."""
    return PIVOT[0] + u * _c - v * _s, PIVOT[1] + u * _s + v * _c

def elev(e, n):
    c = int((e - b.left) / cell); r = int((b.top - n) / cell)
    return dem[np.clip(r, 0, rows - 1), np.clip(c, 0, cols - 1)]

# Framing. Far ranges keep a wide view (SPAN_FAR meters of v across the
# frame, centered on C_FAR, right of Mammoth) so the Ritter Range stays
# in; near ground narrows to SPAN_NEAR around C_NEAR, which enlarges
# Mammoth and puts the ski area right of center, clear of the phone on
# the left. Both ease in with depth squared, so the change is gradual.
SPAN_FAR, SPAN_NEAR = 15500.0, 9766.0
C_FAR, C_NEAR = 5750.0, -1850.0
S_NEAR = 1.0   # height gain toward the camera
# Tilt: DEPTH_PX of screen for the whole depth against heights scaled by HK.
# More depth or less height looks down more steeply, over nearer ridges.
Y0, DEPTH_PX, HK = 300.0, 440.0, 1.0

def frame(d):
    """Span and center (meters of v) of the frame at depth d."""
    k = d * d
    return SPAN_FAR + (SPAN_NEAR - SPAN_FAR) * k, C_FAR + (C_NEAR - C_FAR) * k

def screen(e, n, z):
    """UTM point and height to screen x, y, and depth d (0 far .. 1 near)."""
    u, v = to_uv(e, n)
    d = (u - U_FAR) / (U_NEAR - U_FAR)
    s = 0.42 + S_NEAR * np.clip(d, 0, None)**1.6   # nearer is taller (perspective)
    span, c = frame(d)
    x = W / 2 + (v - c) / span * W
    y = Y0 + d * DEPTH_PX - (z - lo) / (hi - lo) * 560 * HK * s
    return x, y, d

N_LINES = 105
SAMPLES = 520
line_u = np.linspace(U_FAR, U_NEAR, N_LINES)
XS = np.arange(W + 1)
lines_xy, horizons = [], []
for u in line_u:
    # Each line spans the frame at its depth, a little past both edges.
    span, c = frame((u - U_FAR) / (U_NEAR - U_FAR))
    vs = np.linspace(c - 0.54 * span, c + 0.54 * span, SAMPLES)
    pts = [screen(*from_uv(u, v), elev(*from_uv(u, v))) for v in vs]
    x = np.array([p[0] for p in pts]); y = np.array([p[1] for p in pts])
    lines_xy.append((x, y, pts[0][2]))
    horizons.append(np.interp(XS, x, y))
horizons = np.array(horizons)
# nearer_min[k][x]: the highest (smallest y) point of any line nearer than line k.
nearer_min = np.full_like(horizons, np.inf)
for k in range(N_LINES - 2, -1, -1):
    nearer_min[k] = np.minimum(nearer_min[k + 1], horizons[k + 1])

def visible(x, y, d):
    k = int(np.clip(d * (N_LINES - 1), 0, N_LINES - 1))
    xi = int(np.clip(round(x), 0, W))
    return y <= nearer_min[k][xi] + 1.5

def draped(points_map):
    """Map-meter polyline -> list of visible screen segments."""
    segs, cur = [], []
    pts = points_map
    # Densify so occlusion is checked about every 10 m.
    dense = []
    for (a, c) in zip(pts, pts[1:]):
        steps = max(1, int(np.hypot(c[0]-a[0], c[1]-a[1]) / 10))
        for i in range(steps):
            dense.append((a[0] + (c[0]-a[0]) * i/steps, a[1] + (c[1]-a[1]) * i/steps))
    dense.append(pts[-1])
    for me, mn in dense:
        e, n = meta["e0"] + me, meta["n0"] + mn
        x, y, d = screen(e, n, elev(e, n))
        if visible(x, y - 1, d):
            cur.append((x, y - 1))
        elif cur:
            segs.append(cur); cur = []
    if cur: segs.append(cur)
    return [s for s in segs if len(s) > 2]


def simplify(xs, ys, tol=0.45):
    """Ramer-Douglas-Peucker: drop points that move the line less than `tol` px."""
    pts = np.column_stack([xs, ys])
    keep = np.zeros(len(pts), bool); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1: continue
        seg = pts[b] - pts[a]
        rel = pts[a+1:b] - pts[a]
        norm = np.hypot(*seg) or 1.0
        dist = np.abs(seg[0] * rel[:, 1] - seg[1] * rel[:, 0]) / norm
        i = int(np.argmax(dist))
        if dist[i] > tol:
            m = a + 1 + i; keep[m] = True
            stack += [(a, m), (m, b)]
    return pts[keep]

def fmt(v):
    return f"{v:.0f}" if abs(v - round(v)) < 0.05 else f"{v:.1f}"

def pathd(seg):
    p = simplify([q[0] for q in seg], [q[1] for q in seg], 0.35)
    return "M" + " L".join(f"{fmt(x)} {fmt(y)}" for x, y in p)

out = []
for i, (x, y, d) in enumerate(lines_xy):
    t = i / (N_LINES - 1)
    p = simplify(x, y, 0.45)
    pts = " L".join(f"{fmt(a)} {fmt(c)}" for a, c in p)
    # Atmospheric perspective: far lines pale and hazy, near lines ink.
    k = t ** 1.4
    col = "#%02x%02x%02x" % tuple(round(h + (c - h) * k) for h, c in zip(HAZE, (0x1e, 0x27, 0x33)))
    out.append(f'<path d="M{pts} L{W+20} {H+40} L-20 {H+40} Z" fill="{SNOW}"/>'
               f'<path d="M{pts}" fill="none" stroke="{col}" stroke-width="{0.45 + t*0.6:.2f}" stroke-opacity="{0.35 + t*0.3:.2f}"/>')

sky = horizons.min(axis=0)
out.append(f'<path d="M' + " L".join(f"{x} {y:.1f}" for x, y in zip(XS[::3], sky[::3])) + f'" fill="none" stroke="#6f8399" stroke-width="1.3" stroke-opacity="0.8"/>')

# The app's map area in its painted Trail map look (painted.py), over the
# lidar lines and under the runs, lifts and route.
from painted import painted_layer
PAINT_AT = len(out)  # the painted layer's place in the stack (split below)
out.append(painted_layer(screen, dem, b, cell, meta, W, H, DATA + "map_4096.jpg"))

# Runs in their difficulty colors, black runs a touch heavier.
for run in runs_data["runs"]:
    color = RUN_COLOR.get(run["difficulty"], INK)
    width = 2.3 if color == INK else 1.8
    segs = [seg for line in run["lines"] for seg in draped(line)]
    for seg in segs:
            p = pathd(seg)
            out.append(f'<path d="{p}" fill="none" stroke="#ffffff" stroke-width="{width + 1.6}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.85"/>'
                       f'<path d="{p}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"/>')

# Lifts: a thin ink cable with tower dots.
for lift in runs_data["lifts"]:
    line = lift["line"] if isinstance(lift["line"], list) else json.loads(lift["line"])
    for seg in draped(line):
        out.append(f'<path d="{pathd(seg)}" fill="none" stroke="{INK}" stroke-width="1" stroke-opacity="0.5"/>')
        for x, y in seg[::14]:
            out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="1.6" fill="{INK}" fill-opacity="0.5"/>')

# The route: Chair 22's easiest way to the nearest lodge (Eagle Lodge), as
# the app's own search finds it (ways.mjs wrote ways.json). Drawn in the
# app's route style, a dark dashed line on a white halo, never red, which
# the app keeps for closed runs. It plays on repeat with CSS alone:
#   0.0-0.8 s  the "you are here" dot appears and pulses
#   0.8-4.8 s  a mask draws the route from the dot down to the lodge
#   4.8-5.4 s  the lodge pin drops in
#   5.4-8.2 s  hold;  8.2-9.0 s  route and pin fade, and it starts again
# Reduced motion shows the finished route, still.
way = next(w for w in json.load(open(os.path.join(HERE, "ways.json"))) if w["lift"] == "Chair 22")
# The route may pass behind a shoulder of the mountain: the line is drawn
# only where it shows (route_segs), while the reveal follows the whole
# path (full), so the line slips behind the ridge and comes out again.
route_segs = draped(way["path"])
full = [screen(meta["e0"] + me, meta["n0"] + mn, elev(meta["e0"] + me, meta["n0"] + mn))[:2] for me, mn in way["path"]]
d_full = pathd([(x, y - 1) for x, y in full])
d = " ".join(pathd(s) for s in route_segs)
(x0, y0), (x1, y1) = route_segs[0][0], route_segs[-1][-1]
le, ln = way["lodgeAt"]
lx, ly, _ = screen(meta["e0"] + le, meta["n0"] + ln, elev(meta["e0"] + le, meta["n0"] + ln))
BLUE = "#2b7de9"
out.append("""<style>
.route{mask:url(#reveal)}
.draw{stroke-dasharray:1 1;stroke-dashoffset:1;animation:draw 9s linear infinite}
.fade{animation:fade 9s ease-in-out infinite}
.pin{transform-box:fill-box;transform-origin:50% 100%;animation:pin 9s ease-out infinite}
.pulse{transform-box:fill-box;transform-origin:center;animation:pulse 1.8s ease-out infinite}
@keyframes draw{0%,9%{stroke-dashoffset:1;animation-timing-function:cubic-bezier(.45,0,.55,1)}53%,100%{stroke-dashoffset:0}}
@keyframes fade{0%,91%{opacity:1}99%,100%{opacity:0}}
@keyframes pin{0%,53%{opacity:0;transform:translateY(-14px) scale(.6)}60%{opacity:1;transform:translateY(0) scale(1)}91%{opacity:1}99%,100%{opacity:0}}
@keyframes pulse{0%{opacity:.55;transform:scale(1)}100%{opacity:0;transform:scale(2.6)}}
@media (prefers-reduced-motion:reduce){.draw,.fade,.pin,.pulse{animation:none}.draw{stroke-dashoffset:0}.pulse{opacity:0}}
</style>""")
out.append(f'<mask id="reveal" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}">'
           f'<path class="draw" d="{d_full}" pathLength="1" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/></mask>')
out.append(f'<g class="fade"><g class="route">'
           f'<path d="{d}" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>'
           f'<path d="{d}" fill="none" stroke="{INK}" stroke-width="4.6" stroke-dasharray="9 6" stroke-linecap="round" stroke-linejoin="round"/></g></g>')
# Lodge pin: a teardrop with its point on the lodge.
out.append(f'<g class="pin"><path d="M{lx:.1f} {ly:.1f} c-2.5-6-9-9.5-9-16a9 9 0 0 1 18 0c0 6.5-6.5 10-9 16z" fill="{INK}" stroke="#fff" stroke-width="2"/>'
           f'<circle cx="{lx:.1f}" cy="{ly-16:.1f}" r="3.4" fill="#fff"/></g>')
# You are here: the app's blue location dot with a soft pulse.
out.append(f'<circle class="pulse" cx="{x0:.1f}" cy="{y0:.1f}" r="7" fill="{BLUE}"/>'
           f'<circle cx="{x0:.1f}" cy="{y0:.1f}" r="7" fill="{BLUE}" stroke="#fff" stroke-width="2.5"/>')
print("route start", round(x0), round(y0), "end", round(x1), round(y1), "lodge", round(lx), round(ly))

# Three stacked layers, not one file: an SVG shown with <img> may not load
# a picture embedded in it (the design canvas did not), and a separate
# WebP caches on its own. Lines below, the painted map, runs and route on
# top; the page stacks them in one 1440 x 620 box (style.css .scene).
import re, base64
head = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMax slice">'
# The lines fade out at the left edge: the nearest ground there is the
# Sherwin Range south of town, tall and close, and it would stand up
# beside the phone. The mask shades only the line layer.
fade = (f'<defs><linearGradient id="lf" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/>'
        f'<stop offset="1" stop-color="#fff"/></linearGradient>'
        f'<mask id="edge" maskUnits="userSpaceOnUse" x="0" y="0" width="{W}" height="{H}">'
        f'<rect width="{W}" height="{H}" fill="#fff"/><rect width="260" height="{H}" fill="#000"/>'
        f'<rect width="260" height="{H}" fill="url(#lf)"/></mask></defs>')
os.makedirs(OUT, exist_ok=True)
open(os.path.join(OUT, "lines.svg"), "w").write(head + fade + '<g mask="url(#edge)">' + "".join(out[:PAINT_AT]) + "</g></svg>")
open(os.path.join(OUT, "runs.svg"), "w").write(head + "".join(out[PAINT_AT + 1:]) + "</svg>")
m = re.search(r'x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)".*base64,([^"]+)"', out[PAINT_AT])
open(os.path.join(OUT, "paint.webp"), "wb").write(base64.b64decode(m.group(5)))
bx, by, bw, bh = map(float, m.groups()[:4])
# The numbers style.css holds: percentages of the 1440 x 620 box.
pct = lambda v, of: f"{v / of * 100:.3f}%"
print(f".scene__paint  left {pct(bx, W)}  top {pct(by, H)}  width {pct(bw, W)}  height {pct(bh, H)}")
print(f".scene__tag--here   left {pct(x0 + 16, W)}  top {pct(y0 - 14, H)}")
print(f".scene__tag--lodge  left {pct(lx + 18, W)}  top {pct(ly - 34, H)}  (narrow: left {pct(lx, W)})")
