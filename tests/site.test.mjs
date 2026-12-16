/**
 * Checks for the getcornice.com static site. Run with `npm test` (Node 20+,
 * no dependencies).
 *
 * The page makes promises (it loads nothing from other sites, it says it is
 * unofficial) and links to files that are easy to rename or forget. These
 * tests hold the pages to those promises so a careless edit fails in CI
 * instead of on the live site.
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
import { VIEW, turn, halfView, dragLook, swingAt, isTurning, flickSpeed, coastAt } from '../assets/js/look.js';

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
      ...attrValues(html, 'img', 'src'),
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

  test(`${name}: loads nothing from another site, and runs no script but look.js`, () => {
    // The privacy page promises this. Links people click (a href) may leave
    // the site; things the browser fetches on its own may not.
    // rel="canonical" only names the page's address; the browser fetches nothing.
    const linkTags = (html.match(/<link\b[^>]*>/gi) ?? []).filter((t) => !/rel="canonical"/i.test(t));
    const linkHrefs = linkTags.map((t) => t.match(/\shref="([^"]*)"/i)?.[1]).filter(Boolean);
    const fetched = [...linkHrefs, ...attrValues(html, 'img', 'src')];
    // One script is allowed, on the home page only: the 360 photos. Matching
    // the whole tag also rules out inline scripts.
    const scripts = html.match(/<script\b[\s\S]*?<\/script>/gi) ?? [];
    const allowed = name === 'index.html' ? ['<script type="module" src="assets/js/look.js"></script>'] : [];
    for (const url of fetched) assert.ok(!isExternal(url), `${url} is loaded from another site`);
    assert.deepEqual(scripts, allowed);
    assert.equal((html.match(/<script\b/gi) ?? []).length, allowed.length);
    assert.doesNotMatch(html, /<[^>]*\son\w+="/i, 'no inline event handlers');
    assert.doesNotMatch(html, /<iframe\b/i);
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
  const css = readFileSync(join(ROOT, 'style.css'), 'utf8');
  for (const m of css.matchAll(/url\("([^"]+)"\)/g)) {
    assert.ok(!isExternal(m[1]), `${m[1]} is loaded from another site`);
    assert.ok(existsSync(join(ROOT, m[1])), `${m[1]} does not exist`);
  }
  assert.doesNotMatch(css, /@import/);
});

test('the hero art runs no scripts and loads nothing, so the no-scripts promise holds', () => {
  // The hero is three stacked images (tools/hero makes them). An SVG can
  // carry scripts or pull in other files; these must not. The only URL
  // allowed in them is the SVG namespace, which is a name, not a fetch.
  const dir = join(ROOT, 'assets', 'img', 'hero');
  const svgs = readdirSync(dir).filter((n) => n.endsWith('.svg'));
  assert.deepEqual(svgs.sort(), ['lines.svg', 'runs.svg']);
  assert.ok(existsSync(join(dir, 'paint.webp')));
  for (const name of svgs) {
    const svg = readFileSync(join(dir, name), 'utf8');
    assert.doesNotMatch(svg, /<script\b/i, `${name} has a script`);
    assert.doesNotMatch(svg, /\son\w+="/i, `${name} has an event handler`);
    const urls = [...svg.matchAll(/(?:href|src)="([^"]*)"/gi)].map((m) => m[1]);
    for (const url of urls) assert.match(url, /^#/, `${name} loads ${url}`);
    assert.doesNotMatch(svg, /url\((?!#)/i, `${name} loads a file from CSS`);
    assert.doesNotMatch(svg, /—/, `${name} has an em dash`);
  }
});

// Both iPhone buttons go to the same TestFlight public link, and no
// placeholder is left behind.
test('the TestFlight link is filled in, the same in both places', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /REPLACE_ME/);
  const links = [...html.matchAll(/href="(https:\/\/testflight\.apple\.com\/join\/[^"]+)"/g)].map((m) => m[1]);
  assert.equal(links.length, 2, 'expected the hero and the #versions buttons');
  assert.deepEqual(new Set(links), new Set(['https://testflight.apple.com/join/MHu7Kes2']));
});

// Android is invite only (a Play internal test), so the page asks people to
// write in instead of linking to the store, where they would find nothing.
test('the Android beta asks for an email, and the hero link reaches it', () => {
  const html = source(join(ROOT, 'index.html'));
  assert.match(html, /href="#android"/);
  assert.match(html, /id="android"/);
  assert.match(html, /href="mailto:support@getcornice\.com\?subject=Cornice%20Android%20beta&amp;body=/);
  assert.match(html, /Or write to <a href="mailto:support@getcornice\.com">support@getcornice\.com<\/a>/, 'the address shows where mail links do nothing');
  assert.doesNotMatch(html, /play\.google\.com/);
});

// The 360 photos (section #look, assets/js/look.js).

test('look.js contacts no other site, stores nothing and pulls in no other code', () => {
  const js = readFileSync(join(ROOT, 'assets', 'js', 'look.js'), 'utf8');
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
