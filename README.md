# cornice-site

The landing page for Cornice at https://getcornice.com. It introduces the app and sends people to its two versions: the web app at https://app.getcornice.com and the iPhone and iPad beta on TestFlight.

The app itself lives in a separate repository (`mammoth-3d`). This site is static files with no build step and no scripts, and it loads nothing from any other site.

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
- nothing loaded from another site and no `<script>` or `<iframe>` (the privacy page promises this);
- the "not made, endorsed or supported by any ski resort" line;
- alt text on every image;
- the hero art (`assets/img/hero/`) has no scripts, no event handlers and no outside loads;
- no em dashes, and no wording about lessons or instructors (the owner does not want the site to look tied to a resort or its staff).

It also checks that the stylesheet's fonts exist and come from this site. One test is marked todo until the TestFlight link is filled in (see below). CI runs the same tests on every push (`.github/workflows/test.yml`).

## Files

| Path | What it is |
|---|---|
| `index.html` | The landing page: hero with the Mammoth scene and phone mock, "Whoever you're skiing with today", four feature rows, web or iPhone, resorts, footer |
| `privacy/index.html` | Privacy page for this site (it collects nothing); links to the app's own privacy page |
| `style.css` | All styles. Palette and type match the app: ink `#1e2733`, coral `#c2481f`, Bricolage Grotesque headings, Figtree body |
| `assets/fonts/` | Self-hosted fonts (from `@fontsource`), with their SIL Open Font License files |
| `assets/img/` | App icon sizes and app screenshots |
| `assets/img/hero/` | The hero art as three stacked images: `lines.svg` (lidar lines), `paint.webp` (painted Mammoth) and `runs.svg` (the route, drawn on a 9 s loop) |
| `tools/hero/` | The generator for those layers (see "Regenerate the hero art" below) |
| `favicon.png`, `apple-touch-icon.png` | Browser and home-screen icons |
| `tests/site.test.mjs` | The checks above |

## The look

The hero is the "B2" scene. Mammoth Mountain is painted in the app's Trail map look. Mount Ritter, Banner Peak and the Minarets sit behind it in lidar lines. The easiest route the app finds from the top of Chair 22 to Eagle Lodge (12 min, nothing harder than blue) draws itself on a 9 s loop, and is shown still under `prefers-reduced-motion`. A phone mock beside it shows the app's Directions panel for that trip. The design was worked out on a design canvas first: https://claude.ai/artifact/47NWvHcx1AxmMey4yx1JPN

How it is built:

- The art is three stacked images in a 1440x620 box sized with container queries. Three images, not one, because an SVG shown as an `img` may not load a raster embedded inside it.
- The phone is hidden at 860 px and below, and the art is shifted at 760 px and below.
- No red route, because red means closed in the app.
- Chair 22 to Eagle Lodge, not Cornice Bowl to Main Lodge, because Lincoln Mountain hides Main Lodge from this view.
- The view is turned 20 degrees clockwise to show Mammoth's face.
- The painting runs just past the nearest lidar line, so the lodge sits on painted ground.

## Regenerate the hero art

`tools/hero/` holds the generator: `fetch_dem.py` (USGS 3DEP `wide.tif`), `ways.mjs`, `trip.mjs`, `render.py`, `painted.py` and `test_painted.py`, with its own README. It reads the app's data and routing code from a `mammoth-3d` checkout: set `MAMMOTH_3D`, or leave it to default to `../mammoth-3d` beside this repository. It rebuilds the layers byte for byte. `wide.tif` and `ways.json` are gitignored.

## Before launch

1. **TestFlight link.** Replace `REPLACE_ME` in `index.html` (two places) with the public link's code. The todo test passes once it is gone.
2. **"Ski together" screenshot.** The fourth feature row shows the Trail map as a stand-in. Swap in a screenshot of a friend's note pinned on the mountain (there is a TODO comment in `index.html`).
3. **Screenshots say "Mammoth 3D".** They were taken from the local app on 2026-12-06, at 800×600. Retake them at a higher resolution once the website is renamed Cornice.
4. **DNS.** Add the records in "Deploy" at Squarespace.
5. **Email.** Set up support@getcornice.com; the footer and the privacy page already use it.
6. **app.getcornice.com.** Add the domain to the `web` service on Railway (the DNS records are below).
7. **HTTPS.** GitHub Pages had not issued a certificate for getcornice.com. The likely fix is removing and re-adding the custom domain; that has not been approved yet.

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
| `app` | CNAME | the target Railway gives for the app's `web` service, plus Railway's `_railway-verify.app` TXT record |

Squarespace's own default records for the domain (its parking page) are removed. GitHub redirects `www` to the bare domain, and HTTPS is enforced once GitHub has issued the certificate.
