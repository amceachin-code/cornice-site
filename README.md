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
- no em dashes, and no wording about lessons or instructors (the owner does not want the site to look tied to a resort or its staff).

It also checks that the stylesheet's fonts exist and come from this site. One test is marked todo until the TestFlight link is filled in (see below). CI runs the same tests on every push (`.github/workflows/test.yml`).

## Files

| Path | What it is |
|---|---|
| `index.html` | The landing page: hero with the ink ridgeline, "Whoever you're skiing with today", four feature rows, web or iPhone, resorts, footer |
| `privacy/index.html` | Privacy page for this site (it collects nothing); links to the app's own privacy page |
| `style.css` | All styles. Palette and type match the app: ink `#1e2733`, coral `#c2481f`, Bricolage Grotesque headings, Figtree body |
| `assets/fonts/` | Self-hosted fonts (from `@fontsource`), with their SIL Open Font License files |
| `assets/img/` | App icon sizes and app screenshots |
| `favicon.png`, `apple-touch-icon.png` | Browser and home-screen icons |
| `tests/site.test.mjs` | The checks above |

## The look

The hero's ridgeline is an original inline SVG ink drawing, made in the spirit of the pencil mountains on the owner's academic site but not copied from them. Coral and green lines on it are runs, and the tags show the kinds of question the app answers. The design was worked out on a design canvas first: https://claude.ai/artifact/47NWvHcx1AxmMey4yx1JPN

## Before launch

1. **TestFlight link.** Replace `REPLACE_ME` in `index.html` (two places) with the public link's code. The todo test passes once it is gone.
2. **"Ski together" screenshot.** The fourth feature row shows the Trail map as a stand-in. Swap in a screenshot of a friend's note pinned on the mountain (there is a TODO comment in `index.html`).
3. **Screenshots say "Mammoth 3D".** They were taken from the local app on 2026-12-06, at 800×600. Retake them at a higher resolution once the website is renamed Cornice.
4. **DNS.** Add the records in "Deploy" at Squarespace.
5. **Email.** Set up support@getcornice.com; the footer and the privacy page already use it.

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
