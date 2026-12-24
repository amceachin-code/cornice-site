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
- no em dashes, and no wording about lessons or instructors (the owner does not want the site to look tied to a resort or its staff).

It also holds the home page to its look (the tests named "snowline"): the palette and the corner and shadow scales, every color a token, text contrast on each ground, one typeface in three weights with nothing under 13 px, no gradient, pill, uppercase label or tracked-out text, yellow as the one accent, nothing wider than the window from 360 px, every link and button at least 44 px tall, no motion for a visitor who asks for less, and print. And to its content: one headline and one menu, the sections in order, one name for each action, the two trips' numbers, three mountains with a capture each, dates that never break across two lines, the old section anchors, the 360 viewer and the map pins that open it, and the privacy page in the same look.

`tests/beta-form.test.mjs` checks the request form's checks and sending, and runs `tools/beta-form/Code.gs` with stand-ins for Google's mail service. It also checks that a thank-you is kept until it has been seen; the rest of how the pop-up behaves in a browser is checked by hand.

It also checks that the stylesheet's fonts exist and come from this site. CI runs the same tests on every push (`.github/workflows/test.yml`).

The face blur in the 360 photos has its own check, which CI does not run (needs Python with Pillow, and ffmpeg):

```sh
python3 -m unittest discover -s tools/look -p "test_*.py"
```

## Files

| Path | What it is |
|---|---|
| `index.html` | The home page, "Snowline" (light): the header photo with the headline sign on its pole, the way there (Mammoth from the air with a route lit on it, and two trips), the 360 photos, a run's facts and skiers' notes, Plan my day, the rest of the day, where it runs, three mountains, a closing line, footer |
| `privacy/index.html` | Privacy page for this site (it collects only what the beta form sends); links to the app's own privacy page |
| `style.css` | All styles. A light page (paper `#F2F4F1`, ink `#1B2430`), marker yellow `#FFD23F` as the one accent, Overpass in three weights. Every color, corner and shadow is named once at the top, under the rules of the look |
| `assets/fonts/` | Self-hosted fonts (from `@fontsource`), with their SIL Open Font License files |
| `assets/img/` | App icon sizes, photos and app captures. "The pictures" below says which are on the page and how each was made |
| `assets/js/look.js` | The drag-to-look view for the 360 photos: plain WebGL, no library |
| `assets/js/beta-form.js` | The beta request form: opens the pop-up, checks the fields and sends them to the mail script |
| `tools/beta-form/` | The Google Apps Script that emails a request to support@getcornice.com, and how to publish it |
| `assets/img/look/` | Two pictures per 360 spot: `<spot>-360.jpg` (the whole photo) and `<spot>.jpg` (a still at the starting direction) |
| `tools/look/` | `blur_faces.py` blurs bystanders' faces in the 360 photos and their stills, and `test_blur_faces.py` checks that they are blurred |
| `assets/img/hero/`, `tools/hero/` | The painted hero of the earlier designs and its generator. Not on the page since Snowline; kept until the owner says to delete them |
| `favicon.png`, `apple-touch-icon.png` | Browser and home-screen icons |
| `tests/site.test.mjs` | The checks above |

## The look

The page is "Snowline", the light design the owner picked on 2026-12-24 (reading B with A's map, worked out in the app repository under `design/site-redesign`, where a generated demo of it lives). This page was rebuilt from that demo by hand: the generator is a design tool, and nothing it writes is shipped. `style.css` opens with the rules of the look, and `tests/site.test.mjs` holds the page to them. In short: one ground the color of an overcast slope, a few ink signs that point at something real, one yellow for the one thing to press, trail colors only where they mean a run's difficulty, and photographs and app captures as the only pictures.

How it is built:

- The page opens on a photograph of the trail sign at Mammoth's summit, as one `<picture>` with a tall cut below 1000 px. The headline is the one `h1`, on an ink sign. From 1000 px the sign stands on a pole that runs down the page to the summit of the mountain seen from the air, and the menu hangs on it. Below 1000 px the menu is a row of plain links under the photo. There is one menu in the markup.
- The headline names no mountain (the owner's rule).
- The lit route, the names and the round photo pins are drawn over the air picture in the page, not painted into it. A pin opens its own 360 photo (`data-look` on the link, read by `look.js`).
- The white "Cornice" name sits on the photo's sky. Measured on the pixels behind it at every width from 320 to 2560 px, white is 4.4:1 at the least; at 21 px and weight 800 it is large text, which needs 3:1.
- Breakpoints are 740, 821 and 1000 px. Nothing runs past the window from 360 px up, and every link and button is at least 44 px tall.
- Nothing moves by itself except the 360 view, which swings once unless the visitor asks for less motion. In-page links glide only for visitors who have not asked for less.
- Dates are held together with non-breaking spaces so one never breaks across two lines.
- The sections keep the addresses people already have (`#route`, `#look`, `#runs`, `#plan`, `#key`, `#apps`, `#resorts`, `#open`), and the older ones (`#features`, `#who`, `#versions`, `#android`) still land in the right place.

## The pictures

| Picture | What it is and how it was made |
|---|---|
| `snow-summit-up.jpg`, `snow-summit-up-tall.jpg` | The header photo, "Looking up": the Summit trail sign against the sky, cut from the Summit 360 photo so that nobody is in it. A wide cut (2880 x 1704) and a tall one (1170 x 1290) |
| `air-hero-quiet.jpg` | Mammoth from the air in the app's Winter look, made by the design tools in the app repository |
| `pin-bowl.jpg`, `pin-avi.jpg` | Round cuts of the Cornice Bowl and Avi 2 photos for the pins on the map |
| `snow-roundabout.jpg` | Round About, a flat photo, cut to 4:5, with the faces in it blurred |
| `app-desk-directions.jpg`, `app-desk-june.jpg`, `app-desk-brianhead-near.jpg` | Captures of app.getcornice.com taken on 2026-12-24 in a 1440 x 900 window at 2x and scaled to 1280 x 800. Mammoth has Directions open from Main Lodge to Canyon Lodge. June is the map as it opens. Brian Head is moved in three wheel steps toward the middle of the map, because as it opens the map fills only the lower half of the window |
| `app-phone-map.jpg`, `app-phone-run.jpg` | Captures of the same day in a 390 x 844 window at 3x, scaled to 900 x 1948 (the map as it opens) and 693 x 1500 (Broadway's card) |
| `app-phone-plan-form.jpg` | The Plan my day form with a sentence filled in, cut from a capture of 2026-12-17. The form looked the same in the live app on 2026-12-24, so it was not retaken |

The other screenshots in `assets/img/` show earlier looks of the app and are not on the page. Retake a capture when the app changes what it shows: the page's figures (summit heights, the two trips' times and distances, Broadway's numbers) are the ones the captures show.

## The 360 photos

The `#look` section shows three of the app's 360 photos: the Summit trail sign, the top of Cornice Bowl and the top of Avi 2. The originals are single-frame Insta360 videos in the owner's shared Drive folder.

- **The signs** are buttons shaped like the arrow boards on the real Summit sign. Below 1000 px they sit in a row under the view instead of in it. The view opens on the first sign in the markup, Cornice Bowl.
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

**Faces.** Bystanders' faces are blurred in all three photos and their stills (2026-12-24), so no stranger's face is clear when a visitor turns the view. `tools/look/blur_faces.py` lists each head by hand as an oval on the whole photo and blurs the same heads in the still; its opening comment says how to add a spot. It leaves alone a spot that is blurred already, and `python3 tools/look/blur_faces.py --check` says whether every listed head is blurred in the 360s and the stills as they stand. There is no face detector on purpose: a detector misses faces behind goggles and hoods. Photos pushed before that date are still in this public repository's history unblurred.

## The old hero art

`tools/hero/` holds the generator for the painted hero of the earlier designs (`assets/img/hero/`): `fetch_dem.py` (USGS 3DEP `wide.tif`), `ways.mjs`, `trip.mjs`, `render.py`, `painted.py` and `test_painted.py`, with its own README. The page no longer uses it. It reads the app's data and routing code from a `mammoth-3d` checkout: set `MAMMOTH_3D`, or leave it to default to `../mammoth-3d` beside this repository. `wide.tif` and `ways.json` are gitignored.

## Before launch

The Snowline page is on the local branch `redesign` and is not pushed. Before it goes live: the owner reviews it, and Brian Head's last line ("On the web now, in the phone apps with the next beta build") is still true. When the next phone build ships, that line becomes "On the web and in the phone apps".

Not on the page any more, and kept until the owner says to delete them: `assets/img/hero/`, `tools/hero/`, and in `assets/img/` the files `app-desk-brianhead.jpg`, `app-desk-map.jpg`, `app-phone-directions.jpg`, `app-phone-plan.jpg`, `directions.jpg`, `plan.jpg`, `restrooms.jpg`, `runcard.jpg`, `together.jpg`, `trailmap.jpg` and `winter.jpg`. The picture for shared links is still the app icon.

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
