/**
 * Checks for the getcornice.com static site. Run with `npm test` (Node 20+,
 * no dependencies).
 *
 * The page makes promises (it loads nothing from other sites, it says it is
 * unofficial) and links to files that are easy to rename or forget. These
 * tests hold the pages to those promises so a careless edit fails in CI
 * instead of on the live site. They also hold the look (the "snowline:"
 * tests): the paper palette, the one typeface, the real captures of the
 * app, and the things the page does without.
 *
 * The HTML is read with regular expressions rather than a parser: the pages
 * are small, hand-written and attribute values are always double-quoted, so
 * this stays dependency-free. If the markup grows complicated, switch to a
 * real parser.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VIEW, turn, halfView, dragLook, swingAt, isTurning, flickSpeed, coastAt, boardFor } from '../assets/js/look.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Every .html file in the site, skipping tooling folders. */
function htmlFiles(dir = ROOT) {
  const skip = new Set(['node_modules', '.git', '.github', 'tests']);
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (skip.has(name)) return [];
    if (statSync(path).isDirectory()) return htmlFiles(path);
    return name.endsWith('.html') ? [path] : [];
  });
}

/** Attribute values for `attr` on tags named `tag` (e.g. img src). */
function attrValues(html, tag, attr) {
  const tagRe = new RegExp(`<${tag}\\b[^>]*>`, 'gi');
  const attrRe = new RegExp(`\\s${attr}="([^"]*)"`, 'i');
  return [...html.matchAll(tagRe)]
    .map((m) => m[0].match(attrRe)?.[1])
    .filter((v) => v !== undefined);
}

/** The addresses in every srcset on `tag` (each entry is an address, then a size). */
function srcsetUrls(html, tag) {
  return attrValues(html, tag, 'srcset').flatMap((set) => set.split(',').map((one) => one.trim().split(/\s+/)[0]));
}

/** Everything a page makes the browser fetch by itself: stylesheets, icons and pictures. */
function fetchedBy(html) {
  // rel="canonical" only names the page's address; the browser fetches nothing.
  const links = (html.match(/<link\b[^>]*>/gi) ?? []).filter((t) => !/rel="canonical"/i.test(t));
  return [
    ...links.map((t) => t.match(/\shref="([^"]*)"/i)?.[1]).filter(Boolean),
    ...attrValues(html, 'img', 'src'),
    ...attrValues(html, 'source', 'src'),
    ...srcsetUrls(html, 'img'),
    ...srcsetUrls(html, 'source'),
  ];
}

/** True for a link that leaves the site (another host or a mail link). */
function isExternal(url) {
  return /^(https?:)?\/\//i.test(url) || /^(mailto|tel):/i.test(url);
}

/** Resolve a site-relative URL from a page to a path on disk. */
function toDiskPath(pageFile, url) {
  const clean = url.split('#')[0].split('?')[0];
  if (clean === '') return null; // a same-page anchor
  const base = clean.startsWith('/') ? ROOT : dirname(pageFile);
  let path = join(base, clean);
  if (clean.endsWith('/')) path = join(path, 'index.html');
  return path;
}

/** Strip HTML comments so notes to the maintainer are not checked as markup. */
function source(file) {
  return readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
}

/** The markup of `<section id="...">` up to its closing tag. Sections are not nested. */
function section(html, id) {
  const start = html.indexOf(`<section id="${id}"`);
  assert.ok(start >= 0, `no section #${id}`);
  const end = html.indexOf('</section>', start);
  assert.ok(end > start, `section #${id} is never closed`);
  return html.slice(start, end);
}

/** The 360 viewer's script, as text. */
function lookScript() {
  return readFileSync(join(ROOT, 'assets', 'js', 'look.js'), 'utf8');
}

/** The stylesheet without its comments, which name the things it avoids. */
function styles() {
  return readFileSync(join(ROOT, 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The value of a custom property in the stylesheet's :root block. */
function token(css, name) {
  const value = css.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
  assert.ok(value, `no ${name} in style.css`);
  return value;
}

/**
 * The body of the first rule whose whole selector is `selector`, in a
 * stylesheet with its comments out (styles() gives one): a rule that
 * follows a comment is then still found, and a later rule of the same
 * name, in a media query, is not found in its place.
 */
function rule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = css.match(new RegExp(`(?:^|[{};])\\s*${escaped} \\{([^}]*)\\}`))?.[1];
  assert.ok(body !== undefined, `no rule for ${selector}`);
  return body;
}

/**
 * Every block the stylesheet opens with text matching `opener` (a regular
 * expression that ends at the opening brace), with its braces matched, so
 * a media query that holds other blocks is taken whole.
 */
function blocks(css, opener) {
  const found = [];
  const re = new RegExp(opener.source, 'g');
  for (let m = re.exec(css); m; m = re.exec(css)) {
    let depth = 1;
    let end = re.lastIndex;
    for (; end < css.length && depth > 0; end += 1) {
      if (css[end] === '{') depth += 1;
      else if (css[end] === '}') depth -= 1;
    }
    found.push({ start: m.index, end, text: css.slice(m.index, end) });
    re.lastIndex = end;
  }
  return found;
}

/** The stylesheet with those blocks taken out. */
function without(css, opener) {
  let out = '';
  let at = 0;
  for (const b of blocks(css, opener)) {
    out += css.slice(at, b.start);
    at = b.end;
  }
  return out + css.slice(at);
}

const NO_PREFERENCE = /@media [^{]*\(prefers-reduced-motion: no-preference\)[^{]*\{/;
const PRINT = /@media print \{/;

/** The width and height of a JPEG, read from its frame header. */
function jpegSize(file) {
  const b = readFileSync(file);
  assert.equal(b.readUInt16BE(0), 0xffd8, `${file} is not a JPEG`);
  for (let i = 2; i < b.length;) {
    const marker = b[i + 1];
    // The frame headers (SOF0 to SOF15, less the three that are tables).
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error(`${file} has no frame header`);
}

/** A color seen through: `top` (#rrggbb) at `alpha` over `under`, as #rrggbb. */
function over(top, alpha, under) {
  const mix = [1, 3, 5].map((i) => Math.round(parseInt(top.slice(i, i + 2), 16) * alpha + parseInt(under.slice(i, i + 2), 16) * (1 - alpha)));
  return `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** WCAG 2 contrast ratio of two #rrggbb colors. */
function contrast(a, b) {
  const luminance = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The home page without its comments. */
function home() {
  return source(join(ROOT, 'index.html'));
}

/**
 * The top of the home page: the photograph, the headline's board and the
 * main sign. It is a div, not a section, so the menu's first stop is the
 * route. It ends where the first section begins.
 */
function hero(html) {
  const start = html.indexOf('<div id="top" class="hero">');
  assert.ok(start >= 0, 'no #top');
  const end = html.indexOf('<section id="route"');
  assert.ok(end > start, 'the header is not followed by section #route');
  return html.slice(start, end);
}

/** How many times `re` (a global regular expression) is found in `text`. */
function count(text, re) {
  return (text.match(re) ?? []).length;
}

const pages = htmlFiles();

test('there is a home page and a privacy page', () => {
  const names = pages.map((p) => relative(ROOT, p));
  assert.ok(names.includes('index.html'));
  assert.ok(names.includes(join('privacy', 'index.html')));
});

for (const page of pages) {
  const name = relative(ROOT, page);
  const html = source(page);

  test(`${name}: every local link and file exists`, () => {
    const urls = [
      ...attrValues(html, 'a', 'href'),
      ...attrValues(html, 'link', 'href'),
      ...fetchedBy(html),
    ].filter((u) => !isExternal(u));
    for (const url of urls) {
      const path = toDiskPath(page, url);
      if (path) assert.ok(existsSync(path), `${url} does not exist`);
    }
  });

  test(`${name}: same-page anchors point at an id`, () => {
    for (const href of attrValues(html, 'a', 'href')) {
      if (!href.startsWith('#') || href === '#') continue;
      assert.match(html, new RegExp(`id="${href.slice(1)}"`), `${href} has no target`);
    }
  });

  test(`${name}: loads nothing from another site, and runs no script but its own two`, () => {
    // The site's own files fetch nothing from anywhere else (the privacy
    // page names the one outside script, which Cloudflare adds as the page
    // goes out). Links people click (a href) may leave the site; things
    // the browser fetches on its own may not.
    const fetched = fetchedBy(html);
    assert.ok(fetched.length >= 3, 'a stylesheet, an icon and a picture at the least');
    // The patterns in this file read attributes written with double quotes.
    // One written any other way would slip past every check here, so none is.
    for (const tag of html.match(/<[a-z][^>]*>/gi) ?? []) {
      assert.doesNotMatch(tag.replace(/\s[\w:-]+="[^"]*"/g, ''), /=/, `${tag.slice(0, 70)} has an attribute that is not in double quotes`);
    }
    // Nothing else on a page fetches: no styles written into it, and no
    // player, frame or plug-in.
    assert.doesNotMatch(html, /<(?:style|video|audio|object|embed|iframe|frame|base)\b/i);
    assert.doesNotMatch(html, /\sstyle="/i, 'no styles written on an element');
    // Two scripts are allowed, on the home page only: the 360 photos and the
    // beta request form. Matching the whole tag also rules out inline scripts.
    const scripts = html.match(/<script\b[\s\S]*?<\/script>/gi) ?? [];
    const allowed = name === 'index.html' ? ['look', 'beta-form'].map((js) => `<script type="module" src="assets/js/${js}.js"></script>`) : [];
    for (const url of fetched) assert.ok(!isExternal(url), `${url} is loaded from another site`);
    assert.deepEqual(scripts, allowed);
    assert.equal((html.match(/<script\b/gi) ?? []).length, allowed.length);
    assert.doesNotMatch(html, /<[^>]*\son\w+="/i, 'no inline event handlers');
  });

  test(`${name}: says it is unofficial`, () => {
    assert.match(html, /not made, endorsed or supported by any ski resort/);
  });

  test(`${name}: every image has alt text (empty only for decoration)`, () => {
    for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
      assert.match(tag, /\salt="/, `missing alt: ${tag}`);
    }
  });

  test(`${name}: no em dashes in the copy (house style)`, () => {
    assert.doesNotMatch(html, /\u2014/);
  });

  test(`${name}: no wording that suggests a tie to a resort's staff`, () => {
    // Owner's rule (2026-12-06): no lessons or instructors.
    assert.doesNotMatch(html, /\b(lesson|instructor)s?\b/i);
  });
}

test('the stylesheet loads nothing from another site, and its files exist', () => {
  const css = styles();
  const urls = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 4, 'the three font files and the point of a sign');
  for (const url of urls) {
    // A picture written into the stylesheet itself (the point of a sign)
    // is fetched from nowhere. The only address in it is the SVG
    // namespace, which is a name and not a fetch.
    if (url.startsWith('data:image/svg+xml,')) {
      const svg = decodeURIComponent(url);
      assert.deepEqual(svg.match(/https?:[^'"\s)]*/g), ['http://www.w3.org/2000/svg'], 'a picture in the stylesheet names another site');
      assert.doesNotMatch(svg, /<script|href=|url\(|<image|<use|\son\w+=/i);
      continue;
    }
    assert.doesNotMatch(url, /^data:/, 'the only picture written into the stylesheet is an SVG');
    assert.ok(!isExternal(url), `${url} is loaded from another site`);
    assert.ok(existsSync(join(ROOT, url)), `${url} does not exist`);
  }
  // Every url() is double-quoted, so the loop above has seen them all.
  assert.equal(count(css, /url\(/g), urls.length);
  assert.doesNotMatch(css, /@import/);
  // A picture can also be named without url(), in image-set(). With the
  // pictures written into the stylesheet set aside, no address is left.
  const plain = css.replace(/url\("data:image\/svg\+xml,[^"]*"\)/g, '');
  assert.doesNotMatch(plain, /image-set\(|https?:|\/\//i, 'the stylesheet names another site');
});

// Both betas are by request (2026-12-21), so no page gives out the
// TestFlight link or links to a store.
test('no page hands out a beta: both are asked for', () => {
  for (const page of pages) {
    assert.doesNotMatch(source(page), /testflight\.apple\.com|play\.google\.com|REPLACE_ME/, relative(ROOT, page));
  }
});

// Without the script each beta link is an ordinary mail link, so there is
// always a way to ask (beta-form.test.mjs covers the form itself).
test('each beta link asks by email, and the closing link reaches them', () => {
  const html = home();
  // The link beside the last button goes to #apps; the Android row is in
  // there and keeps its own id, for links to #android already out there.
  assert.match(section(html, 'open'), /<a class="link" href="#apps">Apple and Android betas<\/a>/);
  const apps = section(html, 'apps');
  assert.match(apps, /id="android"/);
  for (const [beta, label] of [['apple', 'Apple'], ['android', 'Android']]) {
    assert.match(apps, new RegExp(`<a class="link" data-beta="${beta}" href="mailto:support@getcornice\\.com\\?subject=Cornice%20${label}%20beta&amp;body=`));
  }
  assert.equal(count(apps, /Or write to <a href="mailto:support@getcornice\.com">support@getcornice\.com<\/a>/g), 1, 'the address shows where mail links do nothing');
  // Cloudflare hides mail links behind its own script unless told not to.
  // Every mail link on either page sits between the markers.
  for (const page of pages) {
    const raw = readFileSync(page, 'utf8');
    assert.ok(raw.includes('mailto:'), `${relative(ROOT, page)} has a mail link`);
    assert.doesNotMatch(raw.replace(/<!--email_off-->[\s\S]*?<!--\/email_off-->/g, ''), /mailto:/, `${relative(ROOT, page)}: a mail link is outside email_off`);
  }
  assert.match(readFileSync(join(ROOT, 'index.html'), 'utf8'), /<!--email_off-->\s*<div class="ways">[\s\S]*?<!--\/email_off-->/);
});

// The Snowline look (2026-12-24). The page before it ("First chair") was
// dark, with a painted mountain. To go with the redesigned app the owner
// compared options and chose this one: a paper ground, a photograph taken
// on the mountain, and the app's own signs standing on a pole that runs
// down the page. These tests hold that choice in place, so a later edit
// cannot slide toward a stock landing page one rule at a time. The rules
// themselves are written at the top of style.css.

test('snowline: the palette and the scales are the decided ones', () => {
  const css = styles();
  const want = {
    // Grounds: the paper, the white of a card, the well a picture loads
    // into, and a hairline.
    '--paper': '#f2f4f1', '--white': '#ffffff', '--well': '#eef1ef', '--line': '#dfe4e1',
    // Ink, its softer second voice, and the second line on an ink sign.
    '--ink': '#1b2430', '--soft': '#4e5a66', '--on-ink': '#d3dae1',
    // The one accent, and the trail colors, which mean here what they
    // mean on the mountain.
    '--mark': '#ffd23f', '--green': '#1b8a4b', '--blue': '#1f63c6', '--black': '#14171a',
    '--radius-mark': '2px', '--radius-sm': '8px', '--radius': '16px', '--radius-lg': '20px', '--radius-phone': '24px', '--radius-photo': '28px',
  };
  for (const [name, value] of Object.entries(want)) {
    assert.equal(token(css, name), value, name);
    assert.equal(count(css, new RegExp(`${name}:`, 'g')), 1, `${name} is set once`);
  }
  // Nothing is named and then left unused.
  const named = [...rule(css, ':root').matchAll(/(--[\w-]+):/g)].map((m) => m[1]);
  assert.ok(named.length >= 25);
  for (const name of named) assert.ok(css.includes(`var(${name})`) || css.includes(`var(${name},`), `${name} is never used`);
  // The browser's own bars are the same paper, on both pages.
  for (const page of pages) assert.ok(source(page).includes(`<meta name="theme-color" content="${want['--paper']}">`), relative(ROOT, page));
});

test('snowline: the ground is paper from edge to edge, and every color is a token', () => {
  const css = styles();
  assert.match(rule(css, 'body'), /background: var\(--paper\);\s*color: var\(--ink\);/);
  assert.match(rule(css, ':root'), /color-scheme: light;/);
  // No color is written where it is used. Each has a name at the top.
  const used = css.replace(/:root \{[^}]*\}/, '');
  assert.doesNotMatch(used, /:[^;{}]*(#[0-9a-f]{3,8}\b|rgba?\(|hsla?\()/i);
  const fills = new Set([...css.matchAll(/background(?:-color)?:\s*([^;]+);/g)].map((m) => m[1].trim()));
  for (const fill of fills) {
    assert.match(fill, /^(none|var\(--(paper|white|well|ink|green|blue|veil)\)|var\(--sign-bg, var\(--ink\)\))$/, `background ${fill}`);
  }
  // The page is one sheet: no part of it has a ground of its own. What
  // stands on the paper is a card, a sign or a picture.
  assert.equal(rule(css, '.part').trim(), 'padding-top: var(--pad);');
  for (const m of home().matchAll(/<section id="([\w-]+)"(?: class="([^"]*)")?>/g)) {
    assert.ok(m[1] === 'route' ? m[2] === undefined : m[2] === 'part', `#${m[1]} is a plain part of the page`);
  }
  // A rule between rows is the hairline.
  for (const m of css.matchAll(/border-(?:top|bottom):\s*([^;]+);/g)) assert.equal(m[1].trim(), '1px solid var(--line)');
});

test('snowline: text passes AA on every ground it is set on', () => {
  const css = styles();
  const t = (name) => token(css, name);
  // Ink, the softer ink, and the blue a link turns under the pointer, on
  // each light ground. Blue is also the focus ring, which needs only 3:1.
  for (const ground of ['--paper', '--white', '--well']) {
    for (const text of ['--ink', '--soft', '--blue']) {
      assert.ok(contrast(t(text), t(ground)) >= 4.5, `${text} on ${ground}`);
    }
  }
  // On an ink sign or board: white, and the softer white of a second line.
  assert.ok(contrast(t('--white'), t('--ink')) >= 4.5, 'white on ink');
  assert.ok(contrast(t('--on-ink'), t('--ink')) >= 4.5, 'a second line on ink');
  // On the yellow sign the letters are ink, and stay ink under the pointer
  // (blue on yellow is 4.0:1).
  assert.ok(contrast(t('--ink'), t('--mark')) >= 4.5, 'ink on the yellow sign');
  assert.match(rule(css, 'a.sign:hover'), /color: var\(--sign-ink, var\(--white\)\);/);
  // A drawn edge (the plain button, a field) needs 3:1 against the card.
  assert.ok(contrast(t('--soft'), t('--white')) >= 3, 'a control edge on white');
  // The trail marks are drawn, not written: 3:1 on the light grounds. On
  // an ink sign neither color reaches that (blue is 2.7:1), so a mark on a
  // sign has a white edge, as the marks on a real trail sign do.
  for (const ground of ['--paper', '--white', '--well']) {
    for (const mark of ['--green', '--blue']) assert.ok(contrast(t(mark), t(ground)) >= 3, `the ${mark} mark on ${ground}`);
  }
  assert.equal(rule(css, '.sign .mark').trim(), 'width: 13px; height: 13px; box-shadow: 0 0 0 1.5px var(--white);');
  assert.ok(contrast(t('--white'), t('--ink')) >= 3 && contrast(t('--white'), t('--blue')) >= 3 && contrast(t('--white'), t('--green')) >= 3);
  // Text is ink, soft ink, white (on ink) or blue under the pointer.
  // Nothing else is a text color: not the yellow, and not the green.
  const colors = new Set([...without(css, PRINT).matchAll(/[;{\s]color:\s*([^;]+);/g)].map((m) => m[1].trim()));
  assert.deepEqual([...colors].sort(), ['var(--blue)', 'var(--ink)', 'var(--on-ink)', 'var(--sign-ink, var(--white))', 'var(--soft)', 'var(--white)']);
  // Blue is only ever the color of something pointed at.
  for (const m of css.matchAll(/([^{}]+)\{[^{}]*[;{\s]color: var\(--blue\)[^{}]*\}/g)) assert.match(m[1], /:hover/, `${m[1].trim()} is set in blue`);
});

test('snowline: one typeface, Overpass, in three weights, and no text under 13px', () => {
  const css = styles();
  const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.deepEqual(faces.map((f) => f.match(/font-family:\s*"([^"]+)"/)[1]), ['Overpass', 'Overpass', 'Overpass']);
  assert.deepEqual(faces.map((f) => f.match(/font-weight:\s*(\d+)/)[1]), ['400', '600', '800']);
  // Every weight the stylesheet asks for is one that ships.
  for (const m of css.matchAll(/font-weight:\s*([^;]+);/g)) assert.ok(['400', '600', '800'].includes(m[1].trim()), `weight ${m[1]} is not shipped`);
  const shipped = readdirSync(join(ROOT, 'assets', 'fonts')).sort();
  assert.deepEqual(shipped, ['LICENSE-overpass.txt', 'overpass-latin-400-normal.woff2', 'overpass-latin-600-normal.woff2', 'overpass-latin-800-normal.woff2']);
  // One family everywhere, with the system's own face behind it.
  assert.equal(token(css, '--font'), '"Overpass", system-ui, sans-serif');
  for (const m of css.matchAll(/font-family:\s*([^;]+);/g)) assert.ok(['var(--font)', 'inherit', '"Overpass"'].includes(m[1].trim()), `font-family ${m[1]}`);
  // Headlines are the 800 weight, as the words on a trail sign are, so
  // that is the file the home page fetches early.
  assert.match(css, /h1, h2 \{ font-weight: 800;/);
  assert.match(home(), /<link rel="preload" href="assets\/fonts\/overpass-latin-800-normal\.woff2" as="font" type="font\/woff2" crossorigin>/);
  assert.match(rule(css, 'body'), /font-family: var\(--font\);\s*font-size: 1\.0625rem;/);
  // Sizes are in rem, so they follow the reader's own setting, and the
  // smallest is 13px (the demo's 12.5px was raised: audit, 2026-12-24).
  const sizes = [...css.matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(sizes.length >= 30);
  for (const size of sizes) {
    const least = size.match(/^(?:clamp\()?([\d.]+)rem\b/);
    assert.ok(least, `font-size ${size} is not in rem`);
    assert.ok(Number(least[1]) >= 0.8125, `font-size ${size} is under 13px`);
  }
});

test('snowline: no gradient, glass, pill, uppercase label, dashed rule or tracked-out text', () => {
  const css = styles();
  assert.doesNotMatch(css, /gradient\(/, 'a gradient');
  assert.doesNotMatch(css, /backdrop-filter/, 'glass');
  assert.doesNotMatch(css, /text-transform/, 'an uppercase label');
  // No dashed rules or boxes: they read as an unticked to-do list.
  assert.doesNotMatch(css, /dashed|dotted/);
  // Tracking is 0, or a heading pulled a little tighter.
  for (const m of css.matchAll(/letter-spacing:\s*([^;]+);/g)) assert.match(m[1].trim(), /^(0|-0\.0\d+em)$/, `letter-spacing ${m[1]}`);
  // Words are never centered in a block of their own, as a template's are.
  assert.doesNotMatch(css, /text-align: center/);
});

test('snowline: corners come from the radius scale, and none is a pill', () => {
  const css = styles();
  // Every corner is a token, or 0 where a side meets a sign's point or the
  // page's edge. No length is written in place.
  const one = String.raw`(?:var\(--radius(?:-\w+)?\)|0|inherit)`;
  const allowed = new RegExp(`^${one}(?: ${one})*$`);
  const corners = [...css.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1].trim()).filter((v) => v !== '50%');
  assert.ok(corners.length >= 15, 'the page is not square');
  for (const value of corners) assert.match(value, allowed, `border-radius ${value}`);
  // Round is kept for two drawn things: the green circle of a trail mark,
  // and a photo pin on the map. The pin's focus ring is round too, because
  // the pin's rule comes after the one that gives a ring its small corner.
  const round = [...css.matchAll(/([^{}]+)\{[^{}]*border-radius: 50%[^{}]*\}/g)].map((m) => m[1].trim()).sort();
  assert.deepEqual(round, ['.mark--green', '.pin', '.pin img']);
  assert.ok(css.indexOf('\n.pin {') > css.indexOf('\n:focus-visible {') && css.indexOf('\n:focus-visible {') > 0, 'the pin comes after the focus ring');
  // The scale grows, and it is six steps.
  const px = (name) => parseFloat(token(css, name));
  const steps = ['--radius-mark', '--radius-sm', '--radius', '--radius-lg', '--radius-phone', '--radius-photo'].map(px);
  assert.deepEqual(steps, [...new Set(steps)].sort((x, y) => x - y));
  assert.equal(count(css, /--radius[\w-]*:/g), 6);
  // A control's corner is well short of half its height, which is what
  // would make it a pill.
  assert.match(rule(css, '.btn'), /min-height: 48px;[^}]*border-radius: var\(--radius\)/);
  assert.match(rule(css, '.sign'), /--h: 50px;[^}]*height: var\(--h\);[^}]*border-radius: var\(--radius\) 0 0 var\(--radius\)/);
  assert.match(rule(css, '.sign--menu'), /--h: 44px;/);
  assert.ok(px('--radius') <= 44 / 2 - 4);
  assert.match(rule(css, '.name'), /--h: 30px;[^}]*border-radius: var\(--radius-sm\) 0 0 var\(--radius-sm\)/);
  assert.ok(px('--radius-sm') <= 30 / 2 - 4);
  // Pictures have the larger corners; a phone's capture is rounded like a phone.
  assert.match(rule(css, '.capture'), /border-radius: var\(--radius-lg\)/);
  assert.match(rule(css, '.phone'), /border-radius: var\(--radius-phone\)/);
  assert.match(rule(css, '.day__photo img'), /border-radius: var\(--radius-photo\)/);
});

test('snowline: depth is a short scale, and nothing lifts when pointed at', () => {
  const css = styles();
  // Every shadow is a token, or one of three drawn edges: the plain
  // button's, the white edge of a trail mark on a sign, and the ink line
  // inside a focus ring over a photograph.
  const allowed = ['var(--shadow-rest)', 'var(--shadow-stand)', 'var(--shadow-pole)', 'inset 0 0 0 1.5px var(--soft)', '0 0 0 1.5px var(--white)', '0 0 0 3px var(--ink)'];
  for (const m of css.matchAll(/box-shadow:\s*([^;]+);/g)) assert.ok(allowed.includes(m[1].trim()), `box-shadow ${m[1]}`);
  // A sign has a point, so its shadow follows its shape (a filter), in
  // three sizes for three sizes of sign.
  for (const m of css.matchAll(/[;{\s]filter:\s*([^;]+);/g)) assert.match(m[1].trim(), /^(none|var\(--drop-(name|sign|board)\))$/, `filter ${m[1]}`);
  assert.equal(count(css, /--shadow[\w-]*:/g), 3);
  assert.equal(count(css, /--drop[\w-]*:/g), 3);
  // The one text shadow is under the name that stands on the photograph.
  const shaded = [...css.matchAll(/([^{}]+)\{[^{}]*text-shadow: var\(--letter-edge\)[^{}]*\}/g)].map((m) => m[1].trim());
  assert.deepEqual(shaded, ['.brand']);
  for (const m of css.matchAll(/text-shadow:\s*([^;]+);/g)) assert.ok(['var(--letter-edge)', 'none'].includes(m[1].trim()));
  // Shadows are the ink, never pure black.
  for (const name of ['--shadow-rest', '--shadow-stand', '--shadow-pole', '--drop-name', '--drop-sign', '--drop-board', '--letter-edge']) {
    const colors = [...token(css, name).matchAll(/rgba\(([^)]+)\)/g)].map((m) => m[1]);
    assert.ok(colors.length >= 1, name);
    for (const c of colors) assert.ok(c.startsWith('27, 36, 48, ') || c.startsWith('10, 18, 30, '), `${name} uses ${c}`);
  }
  // A capture, a phone and a note stand on the paper with the same shadow.
  for (const standing of ['.capture', '.phone', '.note', '.plan__shot img']) assert.match(rule(css, standing), /box-shadow: var\(--shadow-stand\)/, standing);
  // Nothing lifts when pointed at: hover never moves a thing or adds a shadow.
  for (const m of css.matchAll(/([^{}]*:hover[^{}]*)\{([^{}]*)\}/g)) {
    assert.doesNotMatch(m[2], /transform|box-shadow|filter/, `${m[1].trim()} lifts on hover`);
  }
  // Where forced colors drop shadows and fills, a real border draws the
  // edge, a sign is a plain box, and a trail mark keeps its color.
  assert.match(css, /@media \(forced-colors: active\) \{\s*\.sign, \.btn, \.board, \.note, \.pin__name, \.look__view, \.look__sign, \.look__hint, \.beta \{ border: 1px solid; \}\s*\.sign::before, \.sign::after, \.look__sign::before, \.look__sign::after \{ display: none; \}\s*\.mark \{ forced-color-adjust: none; \}\s*\}/);
});

test('snowline: yellow is the one accent: the main sign, the lit route and the ring of a photo pin', () => {
  const css = styles();
  // The token, and these uses. Adding one is a decision, not a styling
  // detail, so the list is exact.
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*var\(--mark\)[^{}]*)\}/g)].map((m) => [m[1].trim(), [...m[2].matchAll(/([\w-]+):[^;]*var\(--mark\)/g)].map((u) => u[1])]);
  assert.deepEqual(rules, [
    ['.sign--go', ['--sign-bg']],
    ['.scene__spot', ['fill']],
    ['.scene__casing', ['stroke']],
    ['.pin img', ['border']],
  ]);
  assert.equal(count(css, /#ffd23f/gi), 1, 'the hex is written once, as the token');
  for (const page of pages) assert.doesNotMatch(source(page), /ffd23f/i, 'no yellow written into a page');
  // The yellow sign is the page's main action, and only that: once at the
  // top and once at the foot, with the same words.
  const html = home();
  const main = [...html.matchAll(/<a class="sign sign--go[^"]*" href="([^"]+)">([^<]+)<\/a>/g)].map((m) => `${m[2]} > ${m[1]}`);
  assert.deepEqual(main, ['Open the map > https://app.getcornice.com', 'Open the map > https://app.getcornice.com']);
  assert.equal(count(html, /sign--go/g), 2);
  assert.match(hero(html), /sign--go/);
  assert.match(section(html, 'open'), /sign--go/);
  // On the map the route is drawn twice: wide in yellow, then narrower in
  // its run's color on top, so the yellow shows on both sides.
  const wide = Number(rule(css, '.scene__casing').match(/stroke-width: (\d+)/)[1]);
  const narrow = Number(rule(css, '.scene__run').match(/stroke-width: (\d+)/)[1]);
  assert.ok(wide >= narrow + 6);
  const route = section(html, 'route');
  const drawn = (group) => [...route.match(new RegExp(`<g class="${group}">(.*?)</g>`))[1].matchAll(/href="#(way-\d)"/g)].map((m) => m[1]);
  assert.deepEqual(drawn('scene__casing'), ['way-1', 'way-2', 'way-3', 'way-4']);
  assert.deepEqual(drawn('scene__run'), drawn('scene__casing'));
  for (const way of drawn('scene__casing')) assert.equal(count(route, new RegExp(`<path id="${way}" d="M`, 'g')), 1, `${way} is written once`);
});

test('snowline: drawn lines have round ends and joins', () => {
  const css = styles();
  assert.doesNotMatch(css, /stroke-linecap:\s*(square|butt)/);
  assert.match(rule(css, '.scene__route'), /fill: none; stroke-linecap: round; stroke-linejoin: round;/);
  for (const m of css.matchAll(/stroke-line(?:cap|join):\s*([^;]+);/g)) assert.equal(m[1].trim(), 'round');
});

test('snowline: nothing moves but the page itself, and not for a visitor who asks for less', () => {
  const css = styles();
  // The one motion is the page gliding to a section, and it is inside a
  // no-preference block. (look.js asks the same question for its swing.)
  const calm = without(css, NO_PREFERENCE);
  assert.doesNotMatch(calm, /(?<!over)scroll-behavior/, 'the page glides outside the no-preference block');
  assert.deepEqual(blocks(css, NO_PREFERENCE).map((b) => b.text.replace(/\s+/g, ' ')), ['@media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }']);
  assert.doesNotMatch(css, /@keyframes|infinite|animation|transition/);
  assert.match(lookScript(), /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/);
  // No fade-and-slide on each section, and nothing waits to be revealed:
  // the page is finished in its first frame.
  assert.doesNotMatch(css, /opacity: 0(?:\.0+)?;|visibility: hidden/);
  // The only thing a state moves is a pressed button or sign, by a pixel.
  const moves = /(?:^|[\s;])(?:transform|translate|scale|rotate|zoom|margin[\w-]*|padding[\w-]*|width|height|font-size)\s*:/;
  const moved = [...css.matchAll(/([^{}]*:(?:hover|active|focus|focus-visible|focus-within)(?![\w-])[^{}]*)\{([^{}]*)\}/g)].filter((m) => moves.test(m[2])).map((m) => `${m[1].trim()} { ${m[2].trim()} }`);
  // A menu sign hangs on the pole and does not give when pressed.
  assert.deepEqual(moved, ['a.sign:active { transform: translateY(1px); }', '.btn:active { transform: translateY(1px); }', '.menu a.sign:active { transform: none; }']);
});

test('snowline: nothing runs past the window from 360px up', () => {
  const css = styles();
  // One thing is wider than its box on purpose, a window onto a larger
  // picture: the mountain from the air. It clips itself.
  assert.match(rule(css, '.scene'), /overflow: hidden; overflow: clip;/);
  assert.match(rule(css, '.scene__map'), /width: max\(104%, 900px\);/);
  assert.match(rule(css, '.look__view'), /overflow: hidden;/);
  // The sheet is a share of the page, not of the window: with a classic
  // scrollbar 100vw is wider than the page.
  assert.equal(rule(css, '.wrap').trim(), 'max-width: var(--sheet); margin-inline: auto; padding-inline: var(--gutter);');
  assert.equal(token(css, '--sheet'), '1296px');
  assert.equal(token(css, '--gutter'), 'clamp(20px, 5vw, 72px)');
  assert.doesNotMatch(css, /100vw/);
  // Images never push their box wider, and what shares a row may shrink.
  assert.match(rule(css, 'img'), /max-width: 100%; height: auto/);
  for (const selector of ['.trip > *', '.day__list', '.way__what', '.resort__shot', '.resort']) {
    assert.match(rule(css, selector), /min-width: 0/, selector);
  }
  // What may not wrap is short: a link's name, a figure with its unit, a
  // run's name, a pin's name and the hint over the view.
  const held = [...css.matchAll(/([^{}]+)\{[^{}]*white-space: nowrap[^{}]*\}/g)].map((m) => m[1].trim());
  assert.deepEqual(held, ['.link', '.sign', '.pin__name', '.fig dd', '.fig dt', '.taken span', '.look__hint']);
  // On a phone the menu is a row of four links, 297px of letters. The
  // space between them closes up so they stay in one row at 360px (a
  // second row would hold "Resorts" alone), and no dialog is wider than
  // the window.
  assert.match(rule(css, '.menu'), /flex-wrap: wrap; gap: 0 clamp\(6px, calc\(33\.33vw - 113px\), 13px\);/);
  // The sum is done with the stylesheet's own gutter and gap, so widening
  // either breaks it. The 297px is measured in a browser (Overpass 600 at
  // 15px); a test without a browser cannot measure it again.
  const [, low, vw, less, high] = rule(css, '.menu').match(/gap: 0 clamp\((\d+)px, calc\(([\d.]+)vw - (\d+)px\), (\d+)px\)/).map(Number);
  const gutter = Number(token(css, '--gutter').match(/^clamp\((\d+)px,/)[1]);
  const gapAt = (width) => Math.min(high, Math.max(low, (vw / 100) * width - less));
  assert.ok(360 - 2 * gutter >= 297 + 3 * gapAt(360), 'four links and three gaps fit between the gutters at 360px');
  assert.match(rule(css, '.beta'), /width: min\(100% - 32px, 520px\);/);
  // A place on the map that falls outside its window on a phone is left
  // out, and so is its link.
  assert.match(css, /@media \(max-width: 739\.98px\) \{ \.pin--bowl \{ display: none; \} \}/);
});

test('snowline: every link and button is at least 44px tall', () => {
  const css = styles();
  // Links in a sentence are left as the line they sit in. Everything else
  // that can be pressed has a 44px side (the demo's menu links were 22 to
  // 42px: audit, 2026-12-24).
  assert.match(rule(css, '.link'), /display: inline-flex; align-items: center; min-height: 44px;/);
  assert.match(rule(css, '.brand'), /min-height: 44px;/);
  assert.match(rule(css, '.btn'), /min-height: 48px;/);
  assert.match(rule(css, '.sign--go'), /--h: 62px;/);
  assert.match(rule(css, '.sign--menu'), /--h: 44px;/);
  assert.match(css, /@media \(max-width: 999\.98px\) \{\s*\.menu \.sign \{ height: auto; min-height: 44px;/);
  assert.match(rule(css, '.look__sign'), /--h: 48px;[^}]*height: var\(--h\);/);
  assert.match(css, /\n {2}\.look__sign \{ --h: 44px;/, 'the boards over the view, from 1000px');
  assert.match(rule(css, '.pin'), /width: 76px; height: 76px;/);
  // On the home page every link outside a sentence is one of those.
  const html = home();
  const links = [...html.matchAll(/<a\b([^>]*)>/g)].map((m) => m[1]);
  // (In a sentence: the address under the three ways in, and the two links
  // in the request form's small print.)
  const inSentence = links.filter((a) => !/\sclass="/.test(a));
  assert.deepEqual(inSentence.map((a) => a.match(/href="([^"]+)"/)[1]).sort(), ['mailto:support@getcornice.com', 'mailto:support@getcornice.com', 'privacy/#beta']);
  for (const a of links.filter((x) => /\sclass="/.test(x))) assert.match(a, /\sclass="(skip|brand over-photo|sign sign--(go|menu)[^"]*|pin [^"]*|link)"/, a);
});

test('snowline: the page reads on paper', () => {
  const css = styles();
  const print = blocks(css, PRINT);
  assert.equal(print.length, 1);
  const text = print[0].text;
  // The page is already ink on paper, so print keeps its colors and takes
  // out what needs a script or a pointer.
  assert.match(text, /print-color-adjust: exact;/);
  assert.match(text, /\.skip, \.menu, \.look__signs, \.look__hint, \.look__view canvas, \.beta \{ display: none !important; \}/);
  // A picture is not cut across two sheets, and a heading is not left
  // alone at the foot of one.
  assert.match(text, /figure, \.trip, \.way, \.note, \.resort, \.resort__lead, \.day__list li \{ break-inside: avoid; \}/);
  assert.match(text, /h2, h3 \{ break-after: avoid; \}/);
});

test('the page has one headline, one menu, and its sections in order', () => {
  const html = home();
  // One headline. It names no mountain (owner, 2026-12-24): the mountains
  // are in the sentence under it.
  assert.equal(count(html, /<h1\b/g), 1);
  assert.match(hero(html), /<div class="board">\s*<h1>Ways down from any chair<\/h1>\s*<p>Cornice is a 3D ski map for every level\./);
  assert.doesNotMatch(html.match(/<h1>([^<]+)<\/h1>/)[1], /Mammoth|June|Brian Head/);
  // The skip link is first, and everything but the footer and the request
  // form is inside <main>.
  assert.match(html, /<body>\s*<a class="skip" href="#main">Skip to the content<\/a>/);
  assert.match(html, /<main id="main">\s*<div id="top" class="hero">/);
  assert.match(html, /<\/section>\s*<\/main>\s*<dialog id="beta-dialog"/);
  // The sections, each with its heading. The ids are the old page's, so
  // links that are already out there still land.
  const parts = [...html.matchAll(/<section id="([\w-]+)"[^>]*>([\s\S]*?)<\/section>/g)].map((m) => [m[1], [...m[2].matchAll(/<h2>(?:<span id="[\w-]+"><\/span>)*([^<]+)<\/h2>/g)].map((h) => h[1])]);
  assert.deepEqual(parts, [
    ['route', ['The way there, marked on the mountain']],
    ['look', ['Look around before you drop in']],
    ['runs', ['Know the run before you load the chair']],
    ['plan', ['Plan the day in a sentence']],
    ['key', ['The rest of the day']],
    ['apps', ['Where it runs']],
    ['resorts', ['Three mountains so far']],
    ['open', ['Plan tomorrow tonight']],
  ]);
  // One menu, written once. (The design's mock wrote the headline and the
  // menu twice, once for each width; the stylesheet moves the one.)
  assert.equal(count(html, /<nav\b[^>]*aria-label="Main"/g), 1);
  const menu = section(html, 'route').match(/<nav class="menu wrap" aria-label="Main">([\s\S]*?)<\/nav>/)[1];
  assert.deepEqual([...menu.matchAll(/<a class="sign sign--menu" href="(#[\w-]+)">([^<]+)<\/a>/g)].map((m) => `${m[2]} > ${m[1]}`),
    ['360 photos > #look', 'Plan my day > #plan', 'Where it runs > #apps', 'Resorts > #resorts']);
  assert.equal(count(menu, /<a\b/g), 4);
  // The name at the top goes back to the top.
  assert.match(html, /<header class="site-header">\s*<div class="wrap site-header__in">\s*<a class="brand over-photo" href="#top"><img src="assets\/img\/icon-192\.png" alt="" width="34" height="34">Cornice<\/a>\s*<\/div>\s*<\/header>/);
  // Headings step down one level at a time, so a screen reader's outline
  // has no gap.
  const levels = [...html.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
  assert.equal(levels[0], 1);
  for (let i = 1; i < levels.length; i += 1) assert.ok(levels[i] - levels[i - 1] <= 1, `an h${levels[i]} follows an h${levels[i - 1]}`);
});

test('the header photograph has a tall cut and a wide one, and is described', () => {
  const html = home();
  const picture = hero(html).match(/<picture>([\s\S]*?)<\/picture>/)[1];
  // The wide cut from 1000px, where the headline's board stands in it.
  assert.match(picture, /<source media="\(min-width: 1000px\)" srcset="assets\/img\/snow-summit-up\.jpg" width="2880" height="1704">/);
  const img = picture.match(/<img class="hero__photo" src="assets\/img\/snow-summit-up-tall\.jpg" alt="([^"]+)" width="1170" height="1290" fetchpriority="high">/);
  assert.ok(img, 'the tall cut is the picture itself, and is fetched first');
  assert.match(img[1], /trail sign at the Summit of Mammoth/);
  assert.doesNotMatch(picture, /loading="lazy"/, 'the first picture is not put off');
  for (const [file, w, h] of [['snow-summit-up.jpg', 2880, 1704], ['snow-summit-up-tall.jpg', 1170, 1290]]) {
    assert.deepEqual(jpegSize(join(ROOT, 'assets', 'img', file)), { height: h, width: w }, file);
  }
  // It says where the photograph is from, under it.
  assert.match(section(html, 'route'), /<p class="caption route__credit">The trail sign at the Summit, from one of the 360 photos on the map\. Taken February&nbsp;8,&nbsp;2026\.<\/p>/);
});

test('every picture is given its own size, and all but the first are put off until needed', () => {
  // The size in the page is the file's, so the page does not jump as a
  // picture arrives.
  const html = home();
  const tags = html.match(/<(?:img|source)\b[^>]*>/g);
  assert.equal(tags.length, 14);
  for (const tag of tags) {
    const file = tag.match(/\s(?:src|srcset)="([^"]+)"/)[1];
    const size = { height: Number(tag.match(/\sheight="(\d+)"/)?.[1]), width: Number(tag.match(/\swidth="(\d+)"/)?.[1]) };
    assert.ok(size.width > 0 && size.height > 0, `${file} has no size`);
    if (file.endsWith('.jpg')) assert.deepEqual(size, jpegSize(join(ROOT, file)), file);
    if (!/icon-192|snow-summit-up/.test(file)) assert.match(tag, /\sloading="lazy"/, `${file} is not put off`);
  }
});

test('the captures of the app are real and described, and no picture is kept that the page does not show', () => {
  const html = home();
  const shown = attrValues(html, 'img', 'src').filter((src) => /\/app-[\w-]+\.jpg$/.test(src)).map((src) => src.replace('assets/img/', ''));
  assert.deepEqual(shown, ['app-phone-map.jpg', 'app-phone-run.jpg', 'app-phone-plan-form.jpg', 'app-desk-directions.jpg', 'app-desk-june.jpg', 'app-desk-brianhead-near.jpg']);
  // Each says what it shows and on what.
  for (const tag of html.match(/<img\b[^>]*app-[\w-]+\.jpg[^>]*>/g)) {
    const alt = tag.match(/\salt="([^"]*)"/)[1];
    assert.match(alt, /^Cornice('s Plan my day form| on a phone:| in a desktop browser:)/, alt);
    assert.ok(alt.length >= 60, `"${alt}" says too little`);
  }
  // The two phones stand side by side, and a desktop capture keeps the
  // shape it was taken in.
  const css = styles();
  assert.match(rule(css, '.phone'), /aspect-ratio: 390 \/ 844;[^}]*object-fit: cover; object-position: top;/);
  assert.match(rule(css, '.capture'), /aspect-ratio: 1280 \/ 800;/);
  // Every picture in assets/img is on the page. What only the old look
  // used was removed on 2026-12-24, on the owner's word, and is in the
  // repository's history. A new file that nothing shows fails here, so
  // it is noticed.
  const onDisk = readdirSync(join(ROOT, 'assets', 'img')).filter((n) => n.endsWith('.jpg'));
  const all = attrValues(html, 'img', 'src').concat(attrValues(html, 'source', 'srcset')).map((src) => src.replace('assets/img/', ''));
  assert.deepEqual(onDisk.filter((n) => !all.includes(n)), []);
});

test('copy: each action has one name wherever it is offered', () => {
  const html = home();
  const named = (hrefStart) => [...html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)]
    .filter((m) => m[1].startsWith(hrefStart)).map((m) => m[2].replace(/<[^>]*>/g, '').trim());
  const map = named('https://app.getcornice.com');
  assert.equal(map.length, 3, 'the top, the Any browser row and the foot');
  assert.deepEqual(new Set(map), new Set(['Open the map']));
  assert.deepEqual(named('mailto:support@getcornice.com?subject='), ['Ask for the Apple beta', 'Ask for the Android beta']);
  // One thing to do at the top: the yellow sign.
  assert.equal(count(hero(html), /<a\b/g), 1);
  // A sign that goes nowhere is not a link: Broadway's names a run.
  assert.match(section(html, 'runs'), /<p class="runs__sign"><span class="sign"><span class="mark mark--blue" role="img" aria-label="Blue square"><\/span>Broadway<\/span><\/p>/);
});

// The Apple beta is one TestFlight build for iPhone, iPad and Mac. The
// page once called it "the iPhone beta" in one place and "iPhone and Mac"
// in another, so iPad and Mac owners were not told it was for them
// (review, 2026-12-17).
test('copy: the Apple beta is named one way, with all three devices', () => {
  for (const page of pages) {
    const html = source(page);
    // Wherever the devices are listed, iPad follows iPhone and Mac follows.
    for (const m of html.matchAll(/iPhone[^.<"]{0,30}/g)) {
      assert.match(m[0], /^iPhone, iPad(,| and) Mac/, `${relative(ROOT, page)}: "${m[0]}"`);
    }
    assert.doesNotMatch(html, /iPhone beta|iOS beta/);
  }
  const html = home();
  const apps = section(html, 'apps');
  assert.match(apps, /<h3>iPhone, iPad and Mac<\/h3>\s*<p>By request, on TestFlight<\/p>/);
  assert.match(apps, />Ask for the Apple beta<\/a>/);
  // What the two phone apps share is said once, in full, not twice in a row.
  assert.equal(count(html, /with your blue dot on the 3D mountain/g), 1);
});

// The app's map data comes from OpenStreetMap, which has the run on the
// lit route as "Havent The Foggiest". The page gives it its name.
test('copy: the run on the lit route has its apostrophe, wherever it is named', () => {
  const html = home();
  const route = section(html, 'route');
  const taken = [...route.match(/<p class="taken">([\s\S]*?)<\/p>/)[1].matchAll(/<\/span>([^<]+)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(taken, ["Haven't the Foggiest", 'Sleepy Hollow', 'Lupin']);
  assert.doesNotMatch(html, /Havent/);
  assert.equal(count(route, /Haven't the Foggiest/g), 4, 'the picture, the sign on the map, the trip and its runs');
  // The last two runs stay together, so "Lupin" is not left on a line of
  // its own (review of the mock, 2026-12-24).
  assert.match(route, /<span class="taken__pair">\s*<span><span class="mark mark--green"[^>]*><\/span>Sleepy Hollow<\/span>\s*<span><span class="mark mark--green"[^>]*><\/span>Lupin<\/span>\s*<\/span>/);
});

test('the two trips give their numbers as facts, each under a real heading', () => {
  const html = home();
  const route = section(html, 'route');
  const trips = route.split('<div class="trip">').slice(1);
  assert.equal(trips.length, 2);
  const read = (trip) => ({
    name: trip.match(/<h3>([^<]+)<\/h3>/)?.[1],
    figs: [...trip.matchAll(/<div class="fig"><dt>([^<]+)<\/dt><dd>([^<]+)<\/dd><\/div>/g)].map((m) => `${m[2]} ${m[1]}`),
  });
  // The numbers are the app's own, for the day named in the note under them.
  assert.deepEqual(read(trips[0]), { name: "Haven't the Foggiest to Eagle Lodge", figs: ['11 min in all', '1.7 mi of skiing', '1,906 ft down'] });
  assert.deepEqual(read(trips[1]), { name: 'Main Lodge to Canyon Lodge', figs: ['43 min easiest', '25 min quicker', '24 min fastest'] });
  assert.match(route, /Times and distances are the ones Cornice gave for these two trips on December&nbsp;24,&nbsp;2026\./);
  // A figure is read out as "in all, 11 min" (the label is written first)
  // and shown with the number on top.
  for (const trip of trips) assert.match(trip, /<dl class="figs">/);
  // Three figures share a row, and none is squeezed narrower than its
  // words: with a visitor's own wider text spacing the last one drops to a
  // second row, where a fixed column would print it over its neighbor.
  const css = styles();
  assert.match(rule(css, '.figs'), /display: flex; flex-wrap: wrap;/);
  assert.match(rule(css, '.fig'), /flex: 1 1 28%; min-width: max-content;/);
  assert.match(rule(css, '.fig'), /display: flex; flex-direction: column-reverse;/);
  // The sign at the foot of the lit route gives the same time, and the
  // summit's sign the height the resort posts (owner, 2026-12-24).
  assert.match(route, /Eagle Lodge <small>11 min<\/small>/);
  assert.match(route, /Summit, 11,053 ft <small>where the photo above was taken<\/small>/);
  assert.doesNotMatch(html, /11,057/);
});

test('a trail mark is announced by its name, and drawn in its color', () => {
  const html = home();
  const marks = html.match(/<span class="mark [^>]*>/g);
  assert.ok(marks.length >= 7);
  for (const mark of marks) {
    assert.match(mark, /^<span class="mark mark--(blue" role="img" aria-label="Blue square"|green" role="img" aria-label="Green circle")>$/, mark);
  }
  // The black diamonds on the photo boards are drawn, and named too.
  const diamonds = [...section(html, 'look').matchAll(/<svg viewBox="0 0 \d+ 14" width="\d+" height="14" role="img" aria-label="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(diamonds, ['Black diamond', 'Double black diamond']);
  const css = styles();
  assert.match(rule(css, '.mark--green'), /border-radius: 50%; background: var\(--green\);/);
  assert.match(rule(css, '.mark--blue'), /background: var\(--blue\);/);
  assert.match(rule(css, '.look__sign path'), /fill: var\(--black\); stroke: var\(--white\);/);
});

test('the rest of the day: six things the app does, each under its own heading', () => {
  const key = section(home(), 'key');
  const rows = [...key.matchAll(/<li>\s*<h3>([^<]+)<\/h3>\s*<p>([^<]+)<\/p>\s*<\/li>/g)].map((m) => m[1]);
  assert.deepEqual(rows, ['Restrooms and lodges', 'Suggest my next run', 'Your crew', 'Conditions', 'Three looks', 'Ski patrol']);
  assert.equal(count(key, /<li>/g), 6);
  // Ski patrol is named for Mammoth only: the one mountain whose sign has
  // been seen working in the app. And it says where the location goes.
  assert.match(key, /<h3>Ski patrol<\/h3>\s*<p>At Mammoth, tap the Ski Patrol sign if someone is hurt\.[^<]*Your location stays on your phone\.<\/p>/);
  // The photo is the owner's, with its run and its date.
  assert.match(key, /<figure class="day__photo">\s*<img src="assets\/img\/snow-roundabout\.jpg" alt="[^"]{40,}"[^>]*>\s*<figcaption class="caption">Round About, a green run\. Taken December&nbsp;11,&nbsp;2026\.<\/figcaption>/);
});

test('the page says only what is public', () => {
  // The page promises no leaderboards and no spoken directions.
  for (const page of pages) {
    const html = source(page);
    assert.doesNotMatch(html, /leaderboard|fastest skier|top speed/i, relative(ROOT, page));
    assert.doesNotMatch(html, /\b(audio|spoken|voice|turn-by-turn)\b/i, relative(ROOT, page));
  }
  // It names the mountains that are open to everyone, and no others:
  // here, and in the resorts part, which its own test holds to three
  // cards and the list of what comes next.
  assert.match(hero(home()), /Starting with Mammoth, June Mountain and Brian Head\./);
  assert.match(section(home(), 'apps'), /Mammoth, June Mountain and Brian Head, on a laptop, a tablet or a phone\./);
  // The skiers' notes on the page are examples, and it says so.
  const runs = section(home(), 'runs');
  assert.equal(count(runs, /<li class="note">/g), 2);
  assert.match(runs, /<p class="caption">Two examples of what skiers leave on the map\.<\/p>/);
  assert.match(runs, /a note shows once it has been reviewed\./);
});

test('a date is never broken across two lines', () => {
  const months = 'January|February|March|April|May|June|July|August|September|October|November|December';
  // A date is a month, a day and a year in either order. Its parts are
  // joined by a space that does not break; a plain space or a line break
  // in the source would let it split.
  const gap = '(?:&nbsp;|\\s+)';
  const dates = new RegExp(`\\b(?:(?:${months})${gap}\\d{1,2},${gap}\\d{4}|\\d{1,2}${gap}(?:${months})${gap}\\d{4})`, 'g');
  const found = {};
  for (const page of pages) {
    const all = [...source(page).matchAll(dates)].map((m) => m[0]);
    for (const date of all) assert.doesNotMatch(date, /\s/, `${relative(ROOT, page)}: "${date}" can break`);
    found[relative(ROOT, page)] = all.length;
  }
  assert.deepEqual(found, { 'index.html': 7, 'privacy/index.html': 1 });
});

test('resorts: three mountains with a capture each, and the rest as coming next', () => {
  const page = home();
  const resorts = section(page, 'resorts');
  const cards = resorts.split(/<div class="resort(?:__lead)?">/).slice(1);
  assert.equal(cards.length, 3);
  const read = (card) => ({
    shot: card.match(/<img class="capture" src="assets\/img\/([\w-]+\.jpg)"/)?.[1],
    name: card.match(/<h3>([^<]+)<\/h3>/)?.[1],
    summit: card.match(/<p>Summit at <b>([^<]+)<\/b><\/p>/)?.[1],
    facts: [...card.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]),
  });
  // Mammoth's summit is the figure the resort posts (owner, 2026-12-24).
  assert.deepEqual(read(cards[0]), {
    shot: 'app-desk-directions.jpg',
    name: 'Mammoth',
    summit: '11,053 ft',
    facts: ['Main Lodge, Canyon Lodge, Eagle Lodge and The Mill', '360 photos and the Ski Patrol sign', 'On the web and in the phone apps'],
  });
  assert.deepEqual(read(cards[1]), {
    shot: 'app-desk-june.jpg',
    name: 'June Mountain',
    summit: '10,137 ft',
    facts: ['June Mountain Lodge and June Meadows Chalet', 'On the web and in the phone apps'],
  });
  // Brian Head's card says what the app does not have there, as well as
  // what it has: no live status (the resort does not allow its page to be
  // read for skiers, so the app links to it), and no phone build yet.
  assert.deepEqual(read(cards[2]), {
    shot: 'app-desk-brianhead-near.jpg',
    name: 'Brian Head',
    summit: '10,989 ft',
    facts: ['Navajo Lodge and Giant Steps Lodge', "No live lift status. Cornice links to the resort's report instead.", 'On the web now, in the phone apps with the next beta build'],
  });
  // It has no photos on its map, so the card names none.
  assert.doesNotMatch(cards[2], /photo|360/i);
  // Where a capture's words name the summit sign, it is the card's height.
  for (const card of cards.slice(1)) assert.match(card, new RegExp(`alt="[^"]*the summit sign at ${read(card).summit}"`));
  const next = resorts.match(/<p class="resorts__next"><b>Coming next\.<\/b> ([^<]+)\.<\/p>/)[1].split(/, | and /);
  assert.deepEqual(next, ['Palisades Tahoe', 'Telluride', 'Snow Valley', 'Sun Valley', 'Big Sky', 'Big Bear']);
  // A mountain with a card is not also one still to come.
  for (const card of cards) assert.ok(!next.includes(read(card).name), `${read(card).name} is on a card and under Coming next`);
  // The sentences that list the mountains name the ones with cards, in
  // the cards' order, and the heading counts them.
  const names = cards.map((card) => read(card).name);
  const listed = `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  assert.ok(page.includes(`Starting with ${listed}.</p>`), 'the first paragraph lists the mountains with cards');
  assert.ok(page.includes(`<p>${listed}, on a laptop, a tablet or a phone.</p>`), 'the Any browser line lists them too');
  assert.match(page, new RegExp(`<meta name="description" content="[^"]*Starting with ${listed}\\. `));
  assert.match(resorts, /<h2>Three mountains so far<\/h2>/);
  assert.doesNotMatch(page, /Mammoth and June/);
});

test('where it runs: three ways in, each with a name, who it is open to and one thing to do', () => {
  const apps = section(home(), 'apps');
  const ways = apps.split(/<div(?: id="android")? class="way"(?: tabindex="-1")?>/).slice(1);
  assert.equal(ways.length, 3);
  const read = (way) => {
    const name = way.match(/^\s*<div class="way__name">\s*<h3>([^<]+)<\/h3>\s*<p>([^<]+)<\/p>\s*<\/div>/);
    const get = way.match(/<div class="way__get">([\s\S]*?)<\/div>/)[1];
    return `${name?.[1]}: ${name?.[2]}: ${[...get.matchAll(/<a\b[^>]*>([^<]+)<\/a>/g)].map((m) => m[1]).join(' + ')}`;
  };
  assert.deepEqual(ways.map(read), [
    'Any browser: Open to everyone: Open the map',
    'iPhone, iPad and Mac: By request, on TestFlight: Ask for the Apple beta',
    'Android: By request, on Google Play: Ask for the Android beta',
  ]);
  // One action in each row. (The last piece runs on past its row to the
  // end of the section, so it is cut where the row's action ends.)
  for (const way of ways) {
    const row = way.slice(0, way.indexOf('</div>', way.indexOf('<div class="way__get">')));
    assert.equal(count(row, /<a\b/g), 1);
  }
  // Who it is open to is said in words. The old page drew a dot or a ring
  // before it, and a ring read as an unticked radio button (review,
  // 2026-12-18), so nothing is drawn.
  const css = styles();
  assert.doesNotMatch(css, /\.way__name[^{]*::before|\.status/);
  assert.match(rule(css, '.way__name p'), /font-weight: 600; color: var\(--soft\);/);
});

test('the focus ring shows on every ground, and over the photos', () => {
  const css = styles();
  // On the paper the ring is blue (5.2:1).
  assert.match(css, /\n:focus-visible \{ outline: 3px solid var\(--blue\); outline-offset: 3px; border-radius: var\(--radius-sm\); \}/);
  // No rule takes the ring away, except the Android row, which only takes
  // focus from a jump to it and is not a control.
  const removed = [...css.matchAll(/([^{}]+)\{[^{}]*outline: (?:none|0)[^{}]*\}/g)].map((m) => m[1].trim());
  assert.deepEqual(removed, ['#android']);
  // Over a photograph one color is not enough: blue is lost on a blue sky.
  // There the ring is white with an ink line inside it, so one of the two
  // always shows.
  assert.equal(rule(css, '.over-photo:focus-visible').trim(), 'outline-color: var(--white); box-shadow: 0 0 0 3px var(--ink);');
  assert.ok(contrast(token(css, '--white'), '#384870') >= 3, 'white against the darkest of a photo');
  assert.ok(contrast(token(css, '--ink'), '#e8eef4') >= 3, 'ink against snow');
  // What stands on a photograph says so: the name, the main sign at the
  // top, and the round photos on the map.
  const html = home();
  assert.match(html, /<a class="brand over-photo" href="#top">/);
  assert.match(hero(html), /<a class="sign sign--go over-photo" /);
  const pins = section(html, 'route').match(/<a class="pin [^"]*"/g);
  assert.equal(pins.length, 2);
  for (const pin of pins) assert.match(pin, / over-photo"$/);
  // The 360 view's ring goes inside its edge, doubled the same way, and
  // from 1000px its boards stand on the photo and are ringed like it.
  assert.match(rule(css, '.look__view:focus-visible'), /outline: 3px solid var\(--white\); outline-offset: -3px;/);
  assert.match(rule(css, '.look__view:focus-visible::after'), /inset: 3px;[^}]*border: 3px solid var\(--ink\);/);
  assert.match(css, /@media \(min-width: 1000px\) \{\n(?: {2}.*\n)*? {2}\.look__sign:focus-visible \{ outline-color: var\(--white\); box-shadow: 0 0 0 3px var\(--ink\); \}\n/);
  // A sign's ring follows the whole sign: its point is part of it, not a
  // shape hung outside the link.
  assert.match(rule(css, '.sign::before, .sign::after, .look__sign::before, .look__sign::after'), /position: absolute; top: 0; bottom: 0; z-index: -1; background: var\(--sign-bg, var\(--ink\)\);/);
  // The brand icon sits in a tile with the small corner.
  assert.match(rule(css, '.brand img'), /width: 34px; height: 34px; border-radius: var\(--radius-sm\);/);
});

test('the privacy page wears the same look and says what the site collects', () => {
  // Its text sits on the same sheet (.wrap) as the header and footer.
  const html = source(join(ROOT, 'privacy', 'index.html'));
  assert.match(html, /<main id="main" class="prose wrap">/);
  // Two links come before the text (the name and the map), so the page
  // has the home page's skip link.
  assert.match(html, /<body>\s*<a class="skip" href="#main">Skip to the content<\/a>/);
  // The home page's header without a photo under it: the name in ink,
  // going home, and one link to the map.
  assert.match(html, /<header class="site-header site-header--plain">\s*<div class="wrap site-header__in">\s*<a class="brand" href="\.\.\/"><img src="\.\.\/assets\/img\/icon-192\.png" alt="" width="34" height="34">Cornice<\/a>\s*<nav aria-label="Main">\s*<a class="link" href="https:\/\/app\.getcornice\.com">Open the map<\/a>\s*<\/nav>/);
  assert.match(html, /<footer class="site-footer">\s*<div class="wrap site-footer__in">/);
  assert.match(html, /<nav aria-label="Footer"><a class="link" href="\.\.\/">Home<\/a><\/nav>/);
  assert.match(html, /<link rel="stylesheet" href="\.\.\/style\.css">/);
  const css = styles();
  assert.equal(rule(css, '.site-header--plain').trim(), 'position: static;');
  assert.equal(rule(css, '.site-header--plain .brand, .site-header--plain .brand:hover').trim(), 'color: var(--ink); text-shadow: none;');
  assert.doesNotMatch(rule(css, '.prose'), /width|margin/, 'the sheet (.wrap) sets the edge, not .prose');
  assert.match(css, /\.prose > \* \{ max-width: 680px; \}/);
  // Headings ink, running text the softer ink: both pass AA on the paper
  // (see the contrast test), and neither is set in a color of its own.
  assert.match(css, /\.prose p:not\(\.caption\) \{ color: var\(--soft\); \}/);
  // Every statement, so a change to what the site collects is made on purpose.
  const text = html.slice(html.indexOf('<main'), html.indexOf('</main>')).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  assert.equal(text, [
    'Privacy',
    'This page covers getcornice.com, the page that introduces Cornice. Last changed 24 December 2026.',
    'What this website collects',
    'Two things. What you type into the beta request form, and only when you press Send. And a count of visits, described next. There are no accounts, no cookies and no advertising. The page loads its fonts and pictures from this site only.',
    'Counting visits',
    'Cloudflare, the company that delivers this site, counts visits for us with its Web Analytics. To do that it adds one small script of its own to each page, the only thing here that comes from anyone else. The script sets no cookie and keeps nothing on your device.',
    'When you open a page, the script tells Cloudflare which page it was, the address of the page that linked to it, and how quickly it loaded. From the request itself Cloudflare also notes the country, and the kind of browser and device.',
    'We see totals only, such as how many visits each page had and which countries and sites they came from. Nothing in them tells us who you are. Cloudflare says it does not follow anyone from one website to another, and does not use an internet address or a browser\'s details to tell one visitor from another. If your browser blocks the script, the site works just the same.',
    'The host\'s logs',
    'Like any website, the company that serves it may keep short-lived technical logs of requests, such as the time and the address a request came from, to keep the site running and safe. We do not use them to follow anyone.',
    'The Cornice app',
    'The map itself, on the web, iPhone, iPad, Mac and Android, has its own privacy page, which says what it keeps and why: app.getcornice.com/privacy.',
    'Asking to join a beta',
    'The form asks for your name, your email address, which beta you want and what interests you about Cornice. When you press Send, it goes to a small program we run on Google Workspace, which emails it to our support mailbox. Google carries it for us and, like any host, may log the address it came from.',
    'We use it only to answer you and to add you to the testers. That means giving your email address to Apple for TestFlight, or to Google for Google Play. If you email us instead of using the form, we use what you send in the same way.',
    'Write to us to be taken off the testers, or to have your request deleted.',
    'Contact',
    'Write to support@getcornice.com.',
  ].join(' '));
  assert.match(html, /<a href="https:\/\/app\.getcornice\.com\/privacy\/">app\.getcornice\.com\/privacy<\/a>/);
  // Cloudflare delivers the site and adds its visit counter to each page
  // as it goes out. No file here holds that script, so the tests above
  // cannot see it. While it is on, the page must say so, and must not
  // promise the opposite, here or on the home page.
  assert.match(html, /<h2 id="visits">Counting visits<\/h2>/);
  for (const page of pages) {
    assert.doesNotMatch(source(page), /no analytics|no tracking|nothing from anyone else/i, relative(ROOT, page));
  }
  // The request form's own link to this page lands on the right heading.
  assert.match(html, /<h2 id="beta">Asking to join a beta<\/h2>/);
  assert.match(home(), /href="privacy\/#beta"/);
});

// Links to the old page's sections are out in the world (#versions was
// its "Web or app" menu link). Each id lives on in the section that took
// its place, so an old link still lands on the right part of the page.
test('the old section anchors still land', () => {
  const html = home();
  for (const [old, now] of [['features', 'key'], ['who', 'key'], ['versions', 'apps'], ['android', 'apps']]) {
    assert.equal(count(html, new RegExp(`id="${old}"`, 'g')), 1, `one #${old}`);
    assert.match(section(html, now), new RegExp(`id="${old}"`), `#${old} is in #${now}`);
  }
  // An old id with nothing of its own to show is an empty mark at the
  // start of its section's heading, so the jump lands on the heading.
  for (const old of ['features', 'who', 'versions']) assert.match(html, new RegExp(`<h2>(?:<span id="[\\w-]+"></span>)*<span id="${old}"></span>`));
  // No id is used twice anywhere on a page.
  for (const page of pages) {
    const ids = [...source(page).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${relative(ROOT, page)} repeats an id`);
  }
});

// The 360 photos (section #look, assets/js/look.js).

test('the 360 viewer is wired in, and a still stands in without the script', () => {
  const html = home();
  const look = section(html, 'look');
  // What look.js reaches for: the view with its still and its hint, the
  // signs, and the caption it rewrites.
  assert.match(look, /<div class="look__view"><img src="assets\/img\/look\/cornice-bowl\.jpg" alt="[^"]+" width="1680" height="800" loading="lazy" draggable="false"><p class="look__hint" aria-hidden="true" hidden><\/p><\/div>/);
  assert.match(look, /<div class="look__signs wrap" role="group" aria-label="Choose a 360 photo" hidden>/);
  assert.match(look, /<p class="look__caption caption" aria-live="polite">/);
  const js = lookScript();
  for (const hook of ['#look', '.look__view', '.look__hint', '.look__caption', '.look__sign', '.look__signs']) {
    assert.ok(js.includes(`'${hook}'`), `look.js no longer looks for ${hook}`);
  }
  // The scripts come last, as modules, so the page is read before they run.
  assert.match(html, /<\/footer>\s*<script type="module" src="assets\/js\/look\.js"><\/script>\s*<script type="module" src="assets\/js\/beta-form\.js"><\/script>\s*<\/body>/);
  // Without the script: the signs and the hint stay hidden (they are the
  // only hidden things outside the beta request form, which is closed
  // anyway), and the still fills the view.
  assert.equal(count(html.replace(/<dialog\b[\s\S]*?<\/dialog>/, ''), /\shidden[\s>]/g), 2);
  const css = styles();
  assert.match(css, /\[hidden\] \{ display: none !important; \}/);
  assert.match(rule(css, '.look__view img, .look__view canvas'), /position: absolute; inset: 0; width: 100%; height: 100%;/);
  assert.match(rule(css, '.look__view img'), /object-fit: cover/);
  assert.match(look, /Drag to see how steep it is and which way the signs point\./);
  // The view opens on Cornice Bowl: the script starts on the first board,
  // so the order of the boards is what decides it. No caption calls a
  // photo that turns "a still".
  const boards = [...look.matchAll(/<button class="look__sign" type="button" aria-pressed="(true|false)" data-spot="([\w-]+)"/g)].map((m) => `${m[2]} ${m[1]}`);
  assert.deepEqual(boards, ['cornice-bowl true', 'avi-2 false', 'summit false']);
  const captions = [...look.matchAll(/data-caption="([^"]*)"/g)].map((m) => m[1]).concat(look.match(/<p class="look__caption caption"[^>]*>([^<]*)<\/p>/)?.[1] ?? []);
  assert.equal(captions.length, 4, 'a caption for each board, and the one that shows first');
  for (const caption of captions) assert.doesNotMatch(caption, /\bstills?\b/i, caption);
  // While a 360 photo is showing, the view's own label describes it. The
  // still under it keeps the first photo's description, so the script keeps
  // it from being read out, and gives it back when a still is all there is.
  const showStill = js.slice(js.indexOf('const showStill ='), js.indexOf('const choose ='));
  const choose = js.slice(js.indexOf('const choose ='), js.indexOf('const takeOver ='));
  assert.match(showStill, /still\.removeAttribute\('aria-hidden'\);\s*still\.src = [^\n]+\n\s*still\.alt = sign\.dataset\.alt;/);
  assert.match(choose, /canvas\.hidden = false;[\s\S]*still\.setAttribute\('aria-hidden', 'true'\);[\s\S]*view\.setAttribute\('aria-label', `360 photo\. \$\{sign\.dataset\.alt\}\./);
  // The view can be turned by touch without taking the page's scroll.
  assert.match(rule(css, '.look__view[tabindex]'), /cursor: grab; touch-action: pan-y pinch-zoom;/);
  // The boards are the page's signs: white with ink letters, the chosen
  // one ink with white letters, each a 48px target (44px on the photo).
  assert.match(rule(css, '.look__sign'), /--h: 48px;[^}]*--sign-bg: var\(--white\);[^}]*color: var\(--ink\);/);
  assert.equal(rule(css, '.look__sign[aria-pressed="true"]').trim(), '--sign-bg: var(--ink); color: var(--white);');
});

test('each round photo on the map opens its own 360 photo', () => {
  const html = home();
  const pins = section(html, 'route').match(/<a class="pin [^>]*>[\s\S]*?<\/a>/g);
  assert.equal(pins.length, 2);
  const boards = [...section(html, 'look').matchAll(/<button class="look__sign"[^>]*data-spot="([\w-]+)" data-name="([^"]+)"/g)].map((m) => ({ spot: m[1], name: m[2] }));
  for (const pin of pins) {
    // Without the script it is a link to the section. With it, the link
    // also picks the photo: data-look is a board's data-spot.
    assert.match(pin, /\shref="#look"\s/);
    const board = boards.find((b) => b.spot === pin.match(/\sdata-look="([\w-]+)"/)[1]);
    assert.ok(board, `${pin} names a spot with no board`);
    // The round picture is decoration; the name over it is the link's
    // words, and it is inside the link (in the mock it was not).
    assert.match(pin, /<img src="assets\/img\/pin-[\w-]+\.jpg" alt="" width="360" height="360" loading="lazy" decoding="async">/);
    assert.equal(pin.match(/<span class="pin__name">([^<]+)<\/span><\/a>$/)[1], `${board.name} in 360`);
  }
  assert.match(section(html, 'route'), /Each round picture is a 360 photo\. Tap one to look around\./);
  // The script finds a pin's board by its spot.
  const signs = boards.map((b) => ({ dataset: { spot: b.spot } }));
  assert.equal(boardFor(signs, 'avi-2'), signs[1]);
  assert.equal(boardFor(signs, 'cornice-bowl'), signs[0]);
  assert.equal(boardFor(signs, 'nowhere'), undefined);
  assert.equal(boardFor([], 'avi-2'), undefined);
  // It listens on every such link, and does so before it finds out
  // whether the browser can draw the turning view, so that without WebGL
  // a pin still changes the still. It leaves the link's own jump alone.
  const js = lookScript();
  const wiring = js.indexOf("document.querySelectorAll('a[data-look]')");
  assert.ok(wiring > 0);
  assert.ok(wiring < js.indexOf('if (!painter) return;'), 'the pins are wired before the check for WebGL');
  const handler = js.slice(wiring, js.indexOf('}', wiring));
  assert.match(handler, /const sign = boardFor\(signs, link\.dataset\.look\);\s*if \(sign\) link\.addEventListener\('click', \(\) => pick\(sign\)\);/);
  assert.doesNotMatch(handler, /preventDefault/);
});

test('look.js contacts no other site, stores nothing and pulls in no other code', () => {
  const js = lookScript();
  assert.doesNotMatch(js, /https?:|["'`]\/\//, 'names another site');
  assert.doesNotMatch(js, /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|eval|Function)\s*\(/);
  assert.doesNotMatch(js, /\b(cookie|localStorage|sessionStorage|indexedDB)\b/);
  assert.doesNotMatch(js, /^\s*import\b|\bimport\s*\(/m);
});

test('every 360 sign has its two pictures, and the page starts on the first', () => {
  const html = source(join(ROOT, 'index.html'));
  const signs = html.match(/<button class="look__sign"[^>]*>/g) ?? [];
  assert.equal(signs.length, 3);
  for (const sign of signs) {
    const get = (key) => sign.match(new RegExp(`\\sdata-${key}="([^"]*)"`))?.[1];
    for (const file of [`${get('spot')}.jpg`, `${get('spot')}-360.jpg`]) {
      assert.ok(existsSync(join(ROOT, 'assets', 'img', 'look', file)), `${file} does not exist`);
    }
    for (const key of ['name', 'alt', 'caption']) assert.ok(get(key), `a sign has no data-${key}`);
    for (const key of ['yaw', 'pitch']) assert.ok(Number.isFinite(parseFloat(get(key))), `a sign has no data-${key}`);
  }
  // What shows before (or without) the script must match the first sign.
  const first = (key) => signs[0].match(new RegExp(`\\sdata-${key}="([^"]*)"`))[1];
  assert.ok(html.includes(`<img src="assets/img/look/${first('spot')}.jpg" alt="${first('alt')}"`));
  assert.ok(html.includes(`aria-live="polite">${first('caption')}</p>`));
});

test('look: the tilt stops short of straight up and down', () => {
  assert.equal(turn({ yaw: 0, pitch: 80 }, 0, 50).pitch, 85);
  assert.equal(turn({ yaw: 0, pitch: -80 }, 0, -50).pitch, -85);
  assert.equal(turn({ yaw: 350, pitch: 0 }, 20, 0).yaw, 10);
});

test('look: the view crops like the still it replaces', () => {
  const tan = (degrees) => Math.tan((degrees * Math.PI) / 180);
  const wide = halfView(2000, 500);
  assert.ok(Math.abs(wide.x - tan(VIEW.across / 2)) < 1e-9, 'a wide box shows the full width');
  assert.ok(wide.y < tan(VIEW.down / 2));
  const tall = halfView(390, 420);
  assert.ok(Math.abs(tall.y - tan(VIEW.down / 2)) < 1e-9, 'a narrow box shows the full height');
  assert.ok(Math.abs(tall.x / tall.y - 390 / 420) < 1e-9, 'nothing is stretched');
});

test('look: the picture follows the hand', () => {
  const half = halfView(840, 400).y;
  const left = dragLook({ yaw: 0, pitch: 0 }, -100, 0, 400, half);
  assert.ok(left.yaw > 0, 'dragging left looks right');
  assert.ok(dragLook({ yaw: 0, pitch: 0 }, 0, 100, 400, half).pitch > 0, 'dragging down looks up');
  // Dragging the full height turns by the full height of the view.
  const full = dragLook({ yaw: 0, pitch: 0 }, 0, 400, 400, half).pitch;
  assert.ok(Math.abs(full - VIEW.down) < 0.2);
});

test('look: a slanted swipe turns the view, a scroll does not', () => {
  // Safari cancels the drag once it starts scrolling, at about 10 px, so the
  // answer has to come before then.
  assert.ok(isTurning(-5, 6), 'a thumb setting off at a slant');
  assert.ok(isTurning(5, 0));
  assert.ok(!isTurning(2, 0), 'too soon to tell');
  assert.ok(!isTurning(4, 12), 'a scroll that leans a little');
  assert.ok(!isTurning(0, -40));
});

test('look: a flick coasts the way it was going and settles', () => {
  const trail = [{ x: 300, at: 0 }, { x: 250, at: 40 }, { x: 200, at: 80 }];
  assert.ok(Math.abs(flickSpeed(trail, 100) - -1) < 1e-9, 'pixels per ms');
  assert.equal(flickSpeed(trail, 400), 0, 'a finger that stopped first does not coast');
  assert.equal(flickSpeed([], 0), 0);
  assert.equal(coastAt(0.2, 0), 0);
  assert.ok(coastAt(0.2, 500) > 0 && coastAt(-0.2, 500) < 0);
  assert.ok(coastAt(0.2, 2500) - coastAt(0.2, 2400) < 0.5, 'nearly still by the end');
  assert.equal(coastAt(5, 2500), coastAt(0.4, 2500), 'a hard flick is held to a top speed');
});

test('look: the opening swing ends where it began', () => {
  assert.equal(swingAt(0), 0);
  assert.ok(Math.abs(swingAt(1)) < 1e-9);
  assert.ok(Math.abs(swingAt(0.5) - 25) < 1e-9);
});
