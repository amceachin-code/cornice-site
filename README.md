# cornice-site

**Betas.** Both are by request. The buttons in "Where it runs" open a form that emails support@getcornice.com through a Google Apps Script (`tools/beta-form`, which says how to publish it and what to do with a request). Until the script's address is in the form's `action` in `index.html`, the buttons are plain mail links.

The landing page for Cornice at https://getcornice.com. It introduces the app and sends people to its two versions: the web app at https://app.getcornice.com and, by request, the iPhone, iPad, Mac and Android betas.

The app itself lives in a separate repository (`mammoth-3d`). This site is static files with no build step, and it loads nothing from any other site. It has two scripts, `assets/js/look.js` (turns the 360 photos) and `assets/js/beta-form.js` (the beta request form); the page reads fine without them.

## Run it locally

```sh
npm run serve
```

Then open http://localhost:4173. Any static file server works; `serve` uses Python's.

## Test

```sh
npm test
```

Needs Node 20 or newer, no dependencies. `tests/site.test.mjs` checks every page for:

- local links, images and stylesheets that exist, and same-page anchors with a target;
- nothing loaded from another site (the privacy page promises this), no `<iframe>`, and no script except `look.js` and `beta-form.js` on the home page;
- `look.js` contacts no other site and stores nothing, its turning math is right, and each sign's pictures exist;
- the "not made, endorsed or supported by any ski resort" line;
- alt text on every image;
- the hero art (`assets/img/hero/`) has no scripts, no event handlers and no outside loads;
- no em dashes, and no wording about lessons or instructors (the owner does not want the site to look tied to a resort or its staff).

`tests/beta-form.test.mjs` checks the request form's checks and sending, and runs `tools/beta-form/Code.gs` with stand-ins for Google's mail service. It also checks that a thank-you is kept until it has been seen; the rest of how the pop-up behaves in a browser is checked by hand.

It also checks that the stylesheet's fonts exist and come from this site. CI runs the same tests on every push (`.github/workflows/test.yml`).

## Files

| Path | What it is |
|---|---|
| `index.html` | The home page, "First chair" (dark): the Mammoth scene with the route and skier's notes, your route, runs, Plan my day, the 360 photos, the whole day, where it runs, resorts, a closing band, footer |
| `privacy/index.html` | Privacy page for this site (it collects only what the beta form sends); links to the app's own privacy page |
| `style.css` | All styles. A dark page (ink `#1B2430` and deep `#121923`, white type), highlighter yellow `#FFD23F` as the one accent, Overpass throughout, the same radius and shadow scales as the app |
| `assets/fonts/` | Self-hosted fonts (from `@fontsource`), with their SIL Open Font License files |
| `assets/img/` | App icon sizes and app captures: `app-phone-*.jpg` and `app-desk-*.jpg` are real captures of the redesigned app (2026-12-17; `app-desk-brianhead.jpg` is from 2026-12-24, at 1280 x 800 with the map as it first opens); the older screenshots show the earlier look and are not on the page |
| `assets/js/look.js` | The drag-to-look view for the 360 photos: plain WebGL, no library |
| `assets/js/beta-form.js` | The beta request form: opens the pop-up, checks the fields and sends them to the mail script |
| `tools/beta-form/` | The Google Apps Script that emails a request to support@getcornice.com, and how to publish it |
| `assets/img/look/` | Two pictures per 360 spot: `<spot>-360.jpg` (the whole photo) and `<spot>.jpg` (a still at the starting direction) |
| `assets/img/hero/` | The hero art as three stacked images: `lines.svg` (lidar lines), `paint.webp` (painted Mammoth) and `runs.svg` (the route, drawn on a 9 s loop) |
| `tools/hero/` | The generator for those layers (see "Regenerate the hero art" below) |
| `favicon.png`, `apple-touch-icon.png` | Browser and home-screen icons |
| `tests/site.test.mjs` | The checks above |

## The look

Since 2026-12-17 the page is the dark "First chair" design: the hour before the lifts open, with the painted mountain, the yellow route, skier's notes on white cards and real app captures as the only light. Notes sit on the map from 1280 px up and are listed under it below that. Motion is restrained and off under `prefers-reduced-motion`. The paragraphs below describe the hero scene's construction, which is unchanged; the phone mock and the 9 s loop they mention are gone (the route now draws once).

The hero is the "B2" scene. Mammoth Mountain is painted in the app's Trail map look. Mount Ritter, Banner Peak and the Minarets sit behind it in lidar lines. The easiest route the app finds from the top of Chair 22 to Eagle Lodge (12 min, nothing harder than blue) draws itself on a 9 s loop, and is shown still under `prefers-reduced-motion`. A phone mock beside it shows the app's Directions panel for that trip. The design was worked out on a design canvas first: https://claude.ai/artifact/47NWvHcx1AxmMey4yx1JPN

How it is built:

- The art is three stacked images in a 1440x620 box sized with container queries. Three images, not one, because an SVG shown as an `img` may not load a raster embedded inside it.
- The phone is hidden at 860 px and below, and the art is shifted at 760 px and below.
- No red route, because red means closed in the app.
- Chair 22 to Eagle Lodge, not Cornice Bowl to Main Lodge, because Lincoln Mountain hides Main Lodge from this view.
- The view is turned 20 degrees clockwise to show Mammoth's face.
- The painting runs just past the nearest lidar line, so the lodge sits on painted ground.

## The 360 photos

The `#look` section shows three of the app's 360 photos: the Summit trail sign, the top of Cornice Bowl and the top of Avi 2. The originals are single-frame Insta360 videos in the owner's shared Drive folder.

- **The signs** are buttons shaped like the arrow boards on the real Summit sign. On phones and small tablets (900 px and below) they sit under the view instead of in it.
- **The still** shows until the 360 loads, and is all that shows without scripts or WebGL. It has the same direction and size of view, so the swap does not jump. If you change a sign's `data-yaw` or `data-pitch` in `index.html`, remake its still.
- **Moving it:** drag, or use the arrow keys. A swipe that starts up or down scrolls the page. One that sets off sideways or at a slant takes hold of the view, and from then on turns and tilts it: the script claims it before Safari on iPhone starts a scroll and cancels the drag. After a flick the view coasts, so about three swipes go all the way round (not with reduced motion). It swings out and back once, when half of it is on screen, unless the visitor asks for reduced motion.
- **Uploading is not mentioned** on the page, because the app cannot take a 360 from a run card yet (2026-12-13).

To add or remake a spot (needs ffmpeg):

```sh
ffmpeg -i "Top of Avi 2.mp4" -frames:v 1 frame.png
ffmpeg -i frame.png -vf "scale=4096:2048:flags=lanczos" -map_metadata -1 -q:v 5 assets/img/look/avi-2-360.jpg
ffmpeg -i frame.png -vf "v360=e:rectilinear:h_fov=100:v_fov=59.15:yaw=20:pitch=-8:w=1680:h=800:interp=lanczos" -map_metadata -1 -q:v 4 assets/img/look/avi-2.jpg
```

Then add a `look__sign` button in `index.html`. Look over the whole frame first: a 360 shows everyone around the camera.

## Regenerate the hero art

`tools/hero/` holds the generator: `fetch_dem.py` (USGS 3DEP `wide.tif`), `ways.mjs`, `trip.mjs`, `render.py`, `painted.py` and `test_painted.py`, with its own README. It reads the app's data and routing code from a `mammoth-3d` checkout: set `MAMMOTH_3D`, or leave it to default to `../mammoth-3d` beside this repository. It rebuilds the layers byte for byte. `wide.tif` and `ways.json` are gitignored.

## Before launch

Nothing left on the list. `assets/img/trailmap.jpg` and `assets/img/winter.jpg` are no longer used on the page.

## Deploy

GitHub Pages serves the `main` branch from the repository root; every push to `main` goes live in a minute or two. There is no build step. The `CNAME` file holds the custom domain, `getcornice.com`. The repository is public because Pages on a free GitHub plan needs that; the app's own code stays in the private `mammoth-3d` repository.

DNS is at Squarespace, with the owner's other domains:

| Host | Type | Value |
|---|---|---|
| `@` | A | `185.199.108.153` |
| `@` | A | `185.199.109.153` |
| `@` | A | `185.199.110.153` |
| `@` | A | `185.199.111.153` |
| `www` | CNAME | `amceachin-code.github.io` |
| `app` | CNAME | `2g2lvrli.up.railway.app` (the app's `web` service on Railway) |
| `_railway-verify.app` | TXT | `railway-verify=236fc8cbf5db4305b483efc815117d1b1f980cb82aa8a4445807c62d11e69039` |

Squarespace's own default records for the domain (its parking page) are removed. GitHub redirects `www` to the bare domain, and HTTPS is enforced (the certificate covers both names). If a certificate ever stalls, removing and re-adding the custom domain in the Pages settings starts a new request.
