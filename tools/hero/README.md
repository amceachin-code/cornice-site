# Hero art

How the getcornice.com hero is made: Mammoth Mountain in the app's painted
Trail map look, the Ritter Range behind it in lidar lines, and the easiest
way the app finds from the top of Chair 22 to Eagle Lodge, marked in
highlighter on an ink casing. Nothing in it moves: the route is there from
the first frame.

The page shows three stacked images from `assets/img/hero`:

- `lines.svg`: the lidar scan lines, from USGS 3DEP elevation.
- `paint.webp`: the painted map, the app's own texture laid over the terrain.
- `runs.svg`: runs, lifts, the route, the lodge pin and the location dot
  (no scripts, no styles, no motion).

They are separate files because an SVG shown with `<img>` may not load a
picture embedded inside it.

## What it needs

- A checkout of the app (mammoth-3d) beside this repo, or `MAMMOTH_3D` set to
  its path. The scripts read the app's map data and run its routing code, so
  the route and its wording are exactly what the app says.
- Python 3 with numpy, rasterio and Pillow (mammoth-3d's `pipeline/.venv`
  has all three).
- Node 20 or later.

## Steps

From this folder:

```bash
python3 fetch_dem.py      # once: wide.tif, about 5 MB from USGS
node ways.mjs             # ways.json: the app's ways down, with the route
python3 render.py         # writes the three layers into assets/img/hero
```

`render.py` prints the positions `style.css` needs (`.scene__paint` and the
two sign boards). If the camera or route changes, copy those numbers into
`style.css`, and move the three note pins there too (`.scene__pin--*` and
the matching `.flag--*`), which were placed by hand on their runs.

The painted map's lower edge fades into the snow in front of it
(`foot_fade` in `painted.py`). The `paint.webp` in the repo was rendered
before that fade existed and had it applied once in place
(`python3 painted.py foot <in> <out>`); a fresh `render.py` run fades it
itself, so never run the `foot` command on its output.

`node trip.mjs` prints the app's Directions answer for the route (time,
summary, steps), which is what the route strip under the map in
`index.html` shows.

## Tests

```bash
python3 -m unittest test_painted
```

## Changing the view

The camera is at the top of `render.py`: `TURN_DEG` turns the view about
`PIVOT`, `U_FAR`/`U_NEAR` set how deep the view reaches, and the `SPAN_*` and
`C_*` values frame it. In `painted.py`, `FADE_M` softens the painted map's
edge, `NEAR_D` runs the painting just past the nearest lidar line so the
lodge sits on painted ground, and `FOOT_SIGMA` sets how far the fade at
its foot reaches.

Terrain from USGS 3DEP. Runs and lifts © OpenStreetMap contributors.
