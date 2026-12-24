/**
 * Checks for the getcornice.com static site. Run with `npm test` (Node 20+,
 * no dependencies).
 *
 * The page makes promises (it loads nothing from other sites, it says it is
 * unofficial) and links to files that are easy to rename or forget. These
 * tests hold the pages to those promises so a careless edit fails in CI
 * instead of on the live site. They also hold the look (the "first chair:"
 * tests): the dark palette, the one typeface, the real captures of the app,
 * and the things the page does without.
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

/** The markup of `<section id="...">` up to its closing tag. Sections are not nested. */
function section(html, id) {
  const start = html.indexOf(`<section id="${id}"`);
  assert.ok(start >= 0, `no section #${id}`);
  return html.slice(start, html.indexOf('</section>', start));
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
 * The body of the first rule whose whole selector is `selector`. Comments
 * are taken out first, so a rule that follows one is still found (and a
 * later rule of the same name, in a media query, is not found in its place).
 */
function rule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const body = plain.match(new RegExp(`(?:^|[{};])\\s*${escaped} \\{([^}]*)\\}`))?.[1];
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

  test(`${name}: loads nothing from another site, and runs no script but its own two`, () => {
    // The privacy page promises this. Links people click (a href) may leave
    // the site; things the browser fetches on its own may not.
    // rel="canonical" only names the page's address; the browser fetches nothing.
    const linkTags = (html.match(/<link\b[^>]*>/gi) ?? []).filter((t) => !/rel="canonical"/i.test(t));
    const linkHrefs = linkTags.map((t) => t.match(/\shref="([^"]*)"/i)?.[1]).filter(Boolean);
    const fetched = [...linkHrefs, ...attrValues(html, 'img', 'src')];
    // Two scripts are allowed, on the home page only: the 360 photos and the
    // beta request form. Matching the whole tag also rules out inline scripts.
    const scripts = html.match(/<script\b[\s\S]*?<\/script>/gi) ?? [];
    const allowed = name === 'index.html' ? ['look', 'beta-form'].map((js) => `<script type="module" src="assets/js/${js}.js"></script>`) : [];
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
    assert.doesNotMatch(svg, /\u2014/, `${name} has an em dash`);
  }
});

// The hero has one button (Open the map) and one link down to #apps, where
// each beta gets its sentence of explaining. Both betas are by request
// (2026-12-21), so no page gives out the TestFlight link or links to a store.
test('no page hands out a beta: both are asked for', () => {
  for (const page of pages) {
    assert.doesNotMatch(source(page), /testflight\.apple\.com|play\.google\.com|REPLACE_ME/, relative(ROOT, page));
  }
});

// Without the script each button is an ordinary mail link, so there is
// always a way to ask (beta-form.test.mjs covers the form itself).
test('each beta button asks by email, and the hero link reaches them', () => {
  const html = source(join(ROOT, 'index.html'));
  // The hero's text link goes to #apps; the Android row is inside it and
  // keeps its own id, for links to #android that are already out there.
  assert.match(section(html, 'top'), /href="#apps"/);
  const apps = section(html, 'apps');
  assert.match(apps, /id="android"/);
  for (const [beta, label] of [['apple', 'Apple'], ['android', 'Android']]) {
    assert.match(apps, new RegExp(`<a class="btn btn--plain" data-beta="${beta}" href="mailto:support@getcornice\\.com\\?subject=Cornice%20${label}%20beta&amp;body=`));
  }
  assert.equal((apps.match(/Or write to <a href="mailto:support@getcornice\.com">support@getcornice\.com<\/a>/g) ?? []).length, 2, 'the address shows where mail links do nothing');
  // Cloudflare hides mail links behind its own script unless told not to.
  assert.match(readFileSync(join(ROOT, 'index.html'), 'utf8'), /<!--email_off-->\s*<div class="ways">[\s\S]*?<!--\/email_off-->/);
});

// The First chair look (2026-12-17). The page before it was laid out as a
// printed trail map: grey stock, black type, hairline rules. The owner
// found it dated ("kinda 1990s") beside the redesigned app, compared four
// options and chose the dark one. These tests hold that choice in place,
// so a later edit cannot slide back to a document, or on to a stock dark
// landing page, one rule at a time.

test('first chair: the palette and the scales are the decided ones', () => {
  const css = styles();
  const want = {
    // Grounds, all ink.
    '--deep': '#121923', '--ink': '#1b2430', '--lift': '#2b3749', '--inset': '#172029', '--bezel': '#0a0f15',
    '--glass': 'rgba(18, 25, 35, 0.88)', '--sky-high': '#1c2839', '--sky-low': '#2d3e56',
    // Type, paper, lines.
    '--white': '#ffffff', '--soft': '#b7c1cb', '--paper': '#ffffff', '--paper-ink': '#1b2430', '--paper-hover': '#e4e8e4',
    '--rule': 'rgba(255, 255, 255, 0.11)', '--edge': '#7f8b98', '--ring': 'rgba(255, 255, 255, 0.16)',
    // The one accent, and the colors the app's signs carry.
    '--route': '#ffd23f', '--green': '#2f8f5b', '--blue': '#2f62c8', '--black': '#000000', '--here': '#2b7de9',
    // Shape, smallest to largest.
    '--radius-mark': '2px', '--radius-sm': '6px', '--radius': '12px', '--radius-btn': '14px', '--radius-float': '18px',
    '--radius-panel': '24px', '--radius-desk': '22px', '--radius-phone': '36px',
    '--dur-fast': '120ms',
  };
  for (const [name, value] of Object.entries(want)) assert.equal(token(css, name), value, name);
  // The app's ink is this page's body ground, and its highlighter the accent.
  assert.equal(token(css, '--paper-ink'), token(css, '--ink'));
});

test('first chair: the ground is dark from edge to edge, and every fill is a token', () => {
  const css = styles();
  assert.match(rule(css, 'body'), /background: var\(--deep\);\s*color: var\(--white\);/);
  assert.equal(rule(css, '.part--ink').trim(), 'background: var(--ink);');
  assert.equal(rule(css, '.part--deep').trim(), 'background: var(--deep);');
  // Three grounds, each a step lighter than the one it stands on.
  const light = (hex) => contrast(hex, '#000000');
  const [deep, ink, lift] = ['--deep', '--ink', '--lift'].map((n) => token(css, n));
  assert.ok(light(deep) < light(ink) && light(ink) < light(lift), 'deep, ink, lift');
  assert.ok(contrast(lift, '#ffffff') > 12, 'even the lightest ground is dark');
  // A panel has to stand off the ground by its fill, not only by its 1px
  // edge: at 1.17:1 the panels were lost (review, 2026-12-18).
  assert.ok(contrast(lift, ink) >= 1.3, 'a panel shows on the body ground');
  assert.ok(contrast(lift, deep) >= 1.3, 'a panel shows on the sky');
  // The header's glass is the deep ground, seen through.
  const rgb = [1, 3, 5].map((i) => parseInt(deep.slice(i, i + 2), 16)).join(', ');
  assert.ok(token(css, '--glass').startsWith(`rgba(${rgb}, `));
  // No color is written in place: outside the token table (and the print
  // palette) the stylesheet names no hex and no rgba.
  const table = css.match(/:root \{[^}]*\}/)[0];
  const rest = without(css.replace(table, ''), PRINT);
  assert.doesNotMatch(rest, /#[0-9a-f]{3,8}\b/i, 'a hex outside :root');
  assert.doesNotMatch(rest, /rgba?\(/, 'an rgba outside :root');
  // Paper is for a skier's words and the thing to press, nothing else.
  const paper = [...rest.matchAll(/([^{}]+)\{[^{}]*background: var\(--paper\)[^{}]*\}/g)].map((m) => m[1].trim());
  assert.deepEqual(paper, ['.skip:focus', '.btn', '.scene__sign', '.flag', '.plan__sentence', '.look__hint', '.look__sign[aria-pressed="true"]::after']);
  // The browser's own bars take the same ground, on both pages.
  for (const page of pages) {
    assert.match(source(page), new RegExp(`<meta name="theme-color" content="${deep}">`), relative(ROOT, page));
  }
});

test('first chair: text and control edges pass AA on every ground', () => {
  const css = styles();
  const t = (name) => token(css, name);
  for (const ground of ['--deep', '--ink', '--lift', '--inset']) {
    assert.ok(contrast(t('--white'), t(ground)) >= 4.5, `white text on ${ground}`);
    assert.ok(contrast(t('--soft'), t(ground)) >= 4.5, `pencil text on ${ground}`);
  }
  // A drawn edge (the quiet button, a sign board, the status ring) and the
  // focus ring need 3:1 against what they stand on (WCAG 1.4.11).
  for (const ground of ['--deep', '--ink', '--lift']) {
    assert.ok(contrast(t('--edge'), t(ground)) >= 3, `a control edge on ${ground}`);
    assert.ok(contrast(t('--white'), t(ground)) >= 3, `the focus ring on ${ground}`);
  }
  // Paper: ink letters on the main button, a note and the chosen sign.
  assert.ok(contrast(t('--paper-ink'), t('--paper')) >= 4.5, 'ink on paper');
  assert.ok(contrast(t('--paper-ink'), t('--paper-hover')) >= 4.5, 'ink on a hovered button');
  // The sticky header is glass: at worst a white capture is scrolling
  // under it, and the menu's pencil words must still pass.
  const alpha = Number(t('--glass').match(/, ([\d.]+)\)$/)[1]);
  const worst = over(t('--deep'), alpha, '#ffffff');
  assert.ok(contrast(t('--soft'), worst) >= 4.5, `the menu over a white capture (${worst})`);
  // Text is white, pencil or ink on paper. Nothing else is a text color;
  // above all not the highlighter.
  const colors = new Set([...without(css, PRINT).matchAll(/[;{\s]color:\s*([^;]+);/g)].map((m) => m[1].trim()));
  assert.deepEqual([...colors].sort(), ['var(--paper-ink)', 'var(--soft)', 'var(--white)']);
});

test('first chair: one typeface, Overpass, in three weights, and no font file left over', () => {
  const css = styles();
  const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.deepEqual(faces.map((f) => f.match(/font-family:\s*"([^"]+)"/)[1]), ['Overpass', 'Overpass', 'Overpass']);
  assert.deepEqual(faces.map((f) => f.match(/font-weight:\s*(\d+)/)[1]), ['400', '600', '800']);
  // Every weight the stylesheet asks for is one that ships.
  for (const m of css.matchAll(/font-weight:\s*(\d+)/g)) assert.ok(['400', '600', '800'].includes(m[1]), `weight ${m[1]} is not shipped`);
  const shipped = readdirSync(join(ROOT, 'assets', 'fonts')).sort();
  assert.deepEqual(shipped, ['LICENSE-overpass.txt', 'overpass-latin-400-normal.woff2', 'overpass-latin-600-normal.woff2', 'overpass-latin-800-normal.woff2']);
  // Headings are 600 now (800 everywhere was part of what read as dated),
  // so 600 is the weight the home page fetches early.
  assert.match(css, /h1, h2 \{ font-weight: 600;/);
  assert.match(source(join(ROOT, 'index.html')), /rel="preload" href="assets\/fonts\/overpass-latin-600-normal\.woff2"/);
  // The scale the brief set: a display headline, a lede of 18 to 22px, body 17 to 18px.
  assert.match(rule(css, '.hero h1'), /font-size: clamp\(2\.75rem, 6vw, 5rem\); line-height: 1\.02; letter-spacing: -0\.03em/);
  assert.match(rule(css, 'body'), /font-size: 1\.0625rem;/);
});

test('first chair: no gradient wash, pill, uppercase label or tracked-out text', () => {
  const css = styles();
  // The only gradients are the sky behind the ridge and the fades that
  // melt the art's edges into the ground. No ground, panel or button has one.
  const graded = [...css.matchAll(/([^{}]+)\{[^{}]*gradient\([^{}]*\}/g)].map((m) => m[1].trim());
  assert.deepEqual(graded, ['.scene__art', '.scene__art::before', '.scene__art::after', '.range::after']);
  assert.doesNotMatch(css, /radial-gradient|conic-gradient/);
  // Each fade runs between the page's ground and nothing; the sky uses its three tokens.
  for (const selector of ['.scene__art::before', '.scene__art::after', '.range::after']) {
    const stops = [...rule(css, selector).matchAll(/(var\(--[\w-]+\)|transparent)(?= \d)/g)].map((m) => m[1]);
    assert.ok(stops.length >= 2, selector);
    for (const stop of stops) assert.ok(['var(--deep)', 'transparent'].includes(stop), `${selector} fades to ${stop}`);
  }
  assert.doesNotMatch(css, /text-transform/, 'an uppercase label');
  // Tracking is 0, except a heading pulled a little tighter.
  for (const m of css.matchAll(/letter-spacing:\s*([^;]+);/g)) assert.match(m[1], /^-/, `letter-spacing ${m[1]}`);
  // Only the sticky header blurs what is behind it: no glass cards.
  const blurred = [...without(css, PRINT).matchAll(/([^{}]+)\{[^{}]*backdrop-filter: blur[^{}]*\}/g)].map((m) => m[1].trim());
  assert.deepEqual(blurred, ['.site-header']);
});

test('first chair: corners come from the radius scale, and none is a pill', () => {
  const css = styles();
  // Every corner is a token, a token less an edge's width (the inner layer
  // of a sign board, the screen inside a frame, the ring inside the photo),
  // or 0 where a shape is square on purpose. No lengths written in place.
  const tokenRe = String.raw`var\(--radius(?:-\w+)?\)`;
  const one = String.raw`(?:${tokenRe}|calc\(${tokenRe} - (?:1\.5px|3px|var\(--bezel-\w+\))\)|0)`;
  const allowed = new RegExp(`^${one}(?: ${one})*$`);
  // The one exception is round (50%), kept to the 10px status marks: a
  // drawn dot before a word, never a shape with words on it.
  const round = [...css.matchAll(/([^{}]+)\{([^{}]*border-radius: 50%[^{}]*)\}/g)];
  assert.equal(round.length, 1, 'one rule draws the round marks');
  assert.ok(round[0][1].split(',').every((sel) => /::before\s*$/.test(sel.trim())), 'round is for drawn marks only');
  assert.match(round[0][2], /width: 10px; height: 10px; border-radius: 50%/);
  const corners = [...css.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1].trim()).filter((v) => v !== '50%');
  assert.ok(corners.length >= 15, 'the page is not square');
  for (const value of corners) assert.match(value, allowed, `border-radius ${value}`);
  // The scale grows, and a control's corner is well short of half its
  // height, which is what would make it a pill.
  const px = (name) => parseFloat(token(css, name));
  const steps = ['--radius-mark', '--radius-sm', '--radius', '--radius-btn', '--radius-float', '--radius-panel'].map(px);
  assert.deepEqual(steps, [...steps].sort((x, y) => x - y));
  assert.equal((css.match(/--radius[\w-]*:/g) ?? []).length, 8 + 2, 'eight tokens, and the two a small phone redraws');
  assert.match(rule(css, '.btn'), /min-height: 52px;[^}]*border-radius: var\(--radius-btn\)/);
  assert.ok(px('--radius-btn') < 52 / 2 - 8);
  assert.match(rule(css, '.btn--small'), /min-height: 44px;[^}]*border-radius: var\(--radius\)/);
  assert.ok(px('--radius') < 44 / 2 - 8);
  // Large radii on media and panels (the brief asked for 20 to 28px), and
  // a frame rounded like the device it stands for.
  assert.ok(px('--radius-panel') >= 20 && px('--radius-panel') <= 28);
  for (const panel of ['.key', '.ways', '.scene__route', '.look__view']) {
    assert.match(rule(css, panel), /border-radius: var\(--radius-panel\)/, `${panel} has the panel corner`);
  }
  assert.match(rule(css, '.frame--phone'), /border-radius: var\(--radius-phone\)/);
  assert.match(rule(css, '.frame--phone img'), /border-radius: calc\(var\(--radius-phone\) - var\(--bezel-phone\)\)/);
  assert.match(rule(css, '.frame--desk img'), /border-radius: calc\(var\(--radius-desk\) - var\(--bezel-desk\)\)/);
});

test('first chair: depth is a scale of five, and light comes off the captures', () => {
  const css = styles();
  // Every shadow is a token, the inset edge a quiet button keeps, or the
  // fill inside a sign board's focus ring (see the focus test below).
  const allowed = ['var(--shadow-panel)', 'var(--shadow-ring)', 'var(--shadow-paper)', 'var(--shadow-float)', 'var(--shadow-glow)', 'inset 0 0 0 1.5px var(--edge)', '0 0 0 3px var(--deep)'];
  for (const m of without(css, PRINT).matchAll(/box-shadow:\s*([^;]+);/g)) assert.ok(allowed.includes(m[1].trim()), `box-shadow ${m[1]}`);
  assert.equal((css.match(/--shadow[\w-]*:/g) ?? []).length, 5 + 3, 'five levels, three of them flattened for print');
  assert.doesNotMatch(css, /text-shadow/);
  // Shadows are the night sky at its darkest, never pure black, and the
  // glow is a cool light, not a color.
  for (const name of ['--shadow-paper', '--shadow-float', '--shadow-glow']) {
    const colors = [...token(css, name).matchAll(/rgba\(([^)]+)\)/g)].map((m) => m[1]);
    assert.ok(colors.length >= 1, name);
    for (const c of colors) assert.ok(c.startsWith('4, 8, 14, ') || c.startsWith('150, 185, 235, '), `${name} uses ${c}`);
  }
  // The glow is soft, but there: at 0.13 over 110px it measured 1.07:1
  // against the ground and could not be seen (review, 2026-12-18). So it
  // has a floor as well as a ceiling, and stays close to the frame.
  const glow = token(css, '--shadow-glow').match(/0 0 (\d+)px rgba\(150, 185, 235, ([\d.]+)\)/);
  assert.ok(glow, 'the frame gives off light');
  assert.ok(Number(glow[2]) >= 0.2 && Number(glow[2]) <= 0.3, 'the glow can be seen, and stays soft');
  assert.ok(Number(glow[1]) >= 40 && Number(glow[1]) <= 80, 'the glow stays near its frame');
  // The frame's own dark shadow is pulled in under it, so it does not put
  // out the light of the frame beside it (the two resort cards).
  assert.match(token(css, '--shadow-glow'), /0 30px 60px -24px rgba\(4, 8, 14, /);
  // The captures are light because the app is. Each sits in a dark frame
  // with that glow, never as a bare white box; panels only have an edge.
  assert.equal(rule(css, '.frame').trim(), 'background: var(--bezel); box-shadow: var(--shadow-glow);');
  for (const panel of ['.key', '.ways']) assert.match(rule(css, panel), /background: var\(--lift\); box-shadow: var\(--shadow-panel\)/, panel);
  // A skier's note is paper with a shadow under it.
  assert.match(rule(css, '.flag'), /background: var\(--paper\); color: var\(--paper-ink\); box-shadow: var\(--shadow-paper\)/);
  // The one filter shadow is the halo off the painted snow.
  const haloed = [...without(css, PRINT).matchAll(/([^{}]+)\{[^{}]*drop-shadow[^{}]*\}/g)].map((m) => m[1].trim());
  assert.deepEqual(haloed, ['.scene__paint']);
  // Where forced colors drop shadows and fills, a real border draws the edge.
  assert.match(css, /@media \(forced-colors: active\) \{\s*\.btn, \.flag, \.scene__route, \.plan__sentence, \.frame, \.key, \.ways, \.look__view, \.look__sign, \.look__hint, \.beta \{ border: 1px solid; \}/);
});

test('first chair: the main button is the brightest small thing, and a press puts it down', () => {
  const css = styles();
  // Paper with ink letters, 52px tall, a 16px label in the 600 weight.
  assert.match(rule(css, '.btn'), /min-height: 52px;[^}]*border-radius: var\(--radius-btn\); background: var\(--paper\); color: var\(--paper-ink\); font-size: 1rem; font-weight: 600/);
  assert.match(rule(css, '.btn:hover'), /background: var\(--paper-hover\); color: var\(--paper-ink\)/);
  assert.match(rule(css, '.btn:active'), /transform: translateY\(1px\)/, 'pressed: it sinks');
  // The quiet button has a drawn edge and white letters.
  assert.match(rule(css, '.btn--plain'), /background: transparent; box-shadow: inset 0 0 0 1\.5px var\(--edge\); color: var\(--white\)/);
  // Nothing lifts when pointed at: hover never moves or adds a shadow.
  for (const m of css.matchAll(/([^{}]*:hover[^{}]*)\{([^{}]*)\}/g)) {
    assert.doesNotMatch(m[2], /transform|box-shadow/, `${m[1].trim()} lifts on hover`);
  }
});

test('first chair: highlighter is the one accent: the route, and otherwise a small mark', () => {
  const css = styles();
  // In the stylesheet: the token, and these uses. Adding one is a
  // decision, not a styling detail, so the list is exact: the route glyph
  // on the main button, the stroke under a pointed-at menu link, the bar
  // beside a skier's note, the route's mark before the trip in the hero,
  // the bar beside the day in a sentence, and the route on the closing range.
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*var\(--route\)[^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);
  assert.deepEqual(rules.map((r) => r[0]), [
    '.btn__marker',
    '.site-nav a:not(.btn):hover::after, .site-nav a:not(.btn):focus-visible::after',
    '.note::before',
    '.route-mark__line',
    '.plan__sentence::before',
    '.range__route > path',
  ]);
  // Never text, never a control edge: it is only ever the stroke of a
  // drawn line or the fill of a small bar.
  for (const [selector, body] of rules) {
    const uses = [...body.matchAll(/([\w-]+):\s*var\(--route\)/g)].map((m) => m[1]);
    assert.equal(uses.length, 1, selector);
    assert.ok(['stroke', 'background'].includes(uses[0]), `${selector} uses it as ${uses[0]}`);
  }
  // Small: the stroke and the bars are 4 to 5px thick, with the mark radius.
  assert.match(css, /:focus-visible::after \{[^}]*width: 26px; height: 4px; border-radius: var\(--radius-mark\)/);
  assert.match(rule(css, '.note::before'), /width: 4px; border-radius: var\(--radius-mark\)/);
  assert.match(rule(css, '.plan__sentence::before'), /width: 5px; border-radius: var\(--radius-mark\)/);
  assert.equal((css.match(/#ffd23f/gi) ?? []).length, 1, 'the hex is written once, as the token');
  for (const page of pages) assert.doesNotMatch(source(page), /ffd23f/i, 'no highlighter written into a page');
  // No second accent: nothing else in the table is a saturated color but
  // the signs' own (green, blue) and the location dot.
  // On the map: the route in the hero art, on its ink casing. The casing
  // is the wider line, drawn first.
  const svg = readFileSync(join(ROOT, 'assets', 'img', 'hero', 'runs.svg'), 'utf8');
  const route = svg.slice(svg.indexOf('<g class="route">'), svg.indexOf('</g>', svg.indexOf('<g class="route">')));
  const lines = [...route.matchAll(/stroke="(#[0-9a-f]+)" stroke-width="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]);
  assert.deepEqual(lines.map((l) => l[0]), [token(css, '--ink'), token(css, '--route')]);
  assert.ok(lines[0][1] > lines[1][1], 'the ink casing shows on both sides of the yellow');
  assert.equal((svg.match(/#ffd23f/g) ?? []).length, 1, 'the route is the only highlighter in the art');
  // On the paper button the glyph is drawn the same way: the casing
  // first, then the marker over it, wherever the button appears.
  const html = source(join(ROOT, 'index.html'));
  const glyphs = html.match(/<path class="btn__casing" d="([^"]+)"\/><path class="btn__marker" d="\1"\/>/g) ?? [];
  assert.equal(glyphs.length, (html.match(/btn__marker/g) ?? []).length);
  assert.equal(glyphs.length, 3, 'the hero, the Any browser row and the closing action');
  // The closing range draws the hero's own route: the same path as the art's.
  const closing = html.match(/<svg class="range__route"[^>]*><path pathLength="1" d="([^"]+)"\/>/)[1];
  assert.equal(closing.replace(/\s+/g, ''), route.match(/ d="([^"]+)"/)[1].replace(/\s+/g, ''), 'the closing route is the hero route');
});

test('first chair: drawn symbols have round ends and joins', () => {
  const css = styles();
  assert.doesNotMatch(css, /stroke-linecap:\s*(square|butt)/);
  assert.match(css, /\.key__line \{[^}]*stroke-linecap: round; stroke-linejoin: round/);
  // Every stroke-linecap in the stylesheet is round.
  for (const m of css.matchAll(/stroke-linecap:\s*([^;]+);/g)) assert.equal(m[1].trim(), 'round');
});

test('first chair: motion is two moments, off under reduced motion, and the route is there from the first frame', () => {
  const css = styles();
  // Everything that moves is inside a no-preference block. (The print
  // block only switches motion off.)
  const calm = without(without(css, NO_PREFERENCE), PRINT);
  assert.doesNotMatch(calm, /transition|animation|@keyframes/, 'motion outside the no-preference blocks');
  assert.match(css, /prefers-reduced-motion: reduce\) \{ html \{ scroll-behavior: auto/);
  // Exactly these move: a button answering the pointer, the header taking
  // its ground as the page scrolls, the mountain being lit once, and the
  // route on the closing range drawing as it scrolls into view.
  const moving = blocks(css, NO_PREFERENCE).map((b) => b.text).join('\n');
  const movers = [...moving.matchAll(/([.\w][^{}@]*?) \{[^{}]*(?:animation|transition):/g)].map((m) => m[1].trim());
  assert.deepEqual(movers, ['.btn', '.site-header', '.scene__paint', '.range__route > path']);
  assert.deepEqual([...moving.matchAll(/@keyframes ([\w-]+)/g)].map((m) => m[1]), ['header-in', 'first-light', 'draw']);
  // No fade-and-slide on every section, no stagger, nothing that loops:
  // no keyframe moves anything, and the only thing a state moves is a
  // pressed button, by a pixel.
  assert.doesNotMatch(css, /infinite|animation-delay/);
  for (const frame of blocks(css, /@keyframes [\w-]+ \{/)) assert.doesNotMatch(frame.text, /transform|translate/, frame.text);
  const moved = [...css.matchAll(/([^{}]*:(?:hover|active|focus-visible)[^{}]*)\{[^{}]*transform:[^{}]*\}/g)].map((m) => m[1].trim());
  assert.deepEqual(moved, ['.btn:active']);
  // Without motion (and before it starts) the page is finished: each
  // animation only has a "from" the plain style ends on, and nothing is
  // left transparent or hidden outside a keyframe.
  assert.match(moving, /@keyframes first-light \{ from \{ opacity: 0\.12; \} \}/);
  const still = without(css, /@keyframes [\w-]+ \{/);
  assert.doesNotMatch(still, /opacity: 0(?:\.0+)?;|visibility: hidden/);
  // The hero route used to draw itself on, so the page's one highlighter
  // mark was missing from the first screen and from every picture taken
  // of it at load (review, 2026-12-17). Only the paint is lit; what is
  // marked on the mountain has no entrance.
  for (const marked of ['.scene__layer', '.scene__pin', '.scene__sign', '.flag', '.scene__route']) {
    for (const m of css.matchAll(new RegExp(`(?:^|[{};])\\s*\\${marked}[^{}]*\\{([^{}]*)\\}`, 'g'))) {
      assert.doesNotMatch(m[1], /animation|opacity/, `${marked} has an entrance`);
    }
  }
  for (const name of ['runs.svg', 'lines.svg']) {
    const svg = readFileSync(join(ROOT, 'assets', 'img', 'hero', name), 'utf8');
    assert.doesNotMatch(svg, /<style|animation|@keyframes|<animate|<set\b/i, `${name} moves`);
  }
  const svg = readFileSync(join(ROOT, 'assets', 'img', 'hero', 'runs.svg'), 'utf8');
  assert.doesNotMatch(svg, /<mask|stroke-dashoffset|class="draw"/, 'nothing hides the route');
  const route = svg.slice(svg.indexOf('<g class="route">'), svg.indexOf('</g>', svg.indexOf('<g class="route">')));
  assert.equal((route.match(/<path /g) ?? []).length, 2, 'the casing and the highlighter');
  assert.doesNotMatch(route, /opacity|visibility|display/);
  // And the tool that makes the art no longer writes one.
  const tool = readFileSync(join(ROOT, 'tools', 'hero', 'render.py'), 'utf8');
  assert.doesNotMatch(tool, /@keyframes|animation:|<mask id="reveal"/);
  // The closing route is tied to the scroll position, only where the
  // browser can do that without a script, and it is finished once the
  // whole range is on screen. A range that ended later ("cover") left the
  // route short of the lodge at the foot of the page, which every window
  // reaches with the range still near its lower edge.
  assert.match(moving, /@supports \(animation-timeline: view\(\)\) \{\s*\.range__route > path \{ stroke-dasharray: 1; animation: draw linear both; animation-timeline: view\(\); animation-range: entry 40% entry 100%; \}/);
  assert.match(source(join(ROOT, 'index.html')), /<svg class="range__route"[^>]*><path pathLength="1" /);
});

test('first chair: the header is sticky, and jumps within the page stop short of it', () => {
  const css = styles();
  assert.match(rule(css, '.site-header'), /position: sticky; top: 0; z-index: 20; background: var\(--glass\); border-bottom: 1px solid var\(--rule\);/);
  assert.match(rule(css, '.site-header__in'), /min-height: var\(--header\)/);
  assert.match(rule(css, 'html'), /scroll-padding-top: calc\(var\(--header\) \+ 20px\)/);
  // That is the only offset. A scroll-margin on a target is added to the
  // page's scroll-padding, so old links to #versions and #android stopped
  // about twice as far below the header as every other jump (review,
  // 2026-12-18).
  assert.doesNotMatch(css, /scroll-margin/);
  // One primary action in it, on both pages.
  for (const page of pages) {
    const header = source(page).match(/<header class="site-header">[\s\S]*?<\/header>/)[0];
    assert.equal((header.match(/class="btn/g) ?? []).length, 1, relative(ROOT, page));
  }
});

test('first chair: nothing runs past the window from 360px up', () => {
  // Three things are wider than their box on purpose, each a window onto
  // a larger picture: the hero art, the closing range and a close-up of a
  // capture. Each clips itself, and its section clips at the window.
  const css = styles();
  for (const selector of ['.hero', '.part']) {
    assert.match(rule(css, selector), /overflow-x: hidden; overflow-x: clip;/, `${selector} clips`);
  }
  for (const selector of ['.scene__art', '.range', '.look__view', '.crop']) assert.match(rule(css, selector), /overflow: hidden/, selector);
  // Every section of the page is one of the two.
  const html = source(join(ROOT, 'index.html'));
  for (const m of html.matchAll(/<section id="([\w-]+)" class="([^"]+)"/g)) {
    assert.ok(/\b(hero|part)\b/.test(m[2]), `#${m[1]} clips its overflow`);
  }
  // The sheet is a percentage of the page, not of the window: with a
  // classic scrollbar 100vw is wider than the page.
  assert.match(rule(css, '.wrap'), /width: min\(100% - 2 \* var\(--gutter\), 1200px\)/);
  // Nothing measures by 100vw now: the capture in "Your route" used to,
  // to run 56px past the window's edge, which read as a slip (review,
  // 2026-12-18). It sits on the sheet.
  assert.doesNotMatch(css, /100vw/);
  assert.doesNotMatch(css, /margin-right: calc\(/);
  // Images never push their box wider, and grid children may shrink.
  assert.match(rule(css, 'img'), /max-width: 100%; height: auto/);
  for (const selector of ['.scene', '.route__media', '.runs__media', '.plan__media', '.day__media', '.resort']) {
    assert.match(rule(css, selector), /min-width: 0/, selector);
  }
  assert.doesNotMatch(css, /white-space: nowrap[^}]*\}\s*\.(?:part__lede|lede)/);
});

test('first chair: the page reads on paper', () => {
  const css = styles();
  const print = blocks(css, PRINT);
  assert.equal(print.length, 1);
  const text = print[0].text;
  // The grounds turn white and the type turns to ink, at AA.
  const p = (name) => text.match(new RegExp(`${name}: ([^;]+);`))?.[1];
  for (const ground of ['--deep', '--ink', '--lift']) assert.equal(p(ground), '#ffffff', ground);
  assert.ok(contrast(p('--white'), '#ffffff') >= 4.5 && contrast(p('--soft'), '#ffffff') >= 4.5);
  assert.ok(contrast(p('--soft'), p('--inset')) >= 4.5 && contrast(p('--edge'), '#ffffff') >= 3);
  // The art's lines go back to ink on white, the fades go, nothing moves,
  // and what needs a script or a pointer is left out.
  assert.match(text, /\.scene__lines, \.range__lines, \.scene__paint \{ filter: none; \}/);
  assert.match(text, /\.scene__art::before, \.scene__art::after, \.range::after \{ display: none; \}/);
  assert.match(text, /animation: none !important; transition: none !important;/);
  assert.match(text, /\.site-header \{ position: static;/);
  assert.match(text, /\.skip, \.site-nav, \.look__signs, \.look__hint, \.look__view canvas \{ display: none !important; \}/);
  assert.match(text, /print-color-adjust: exact;/);
  // A picture is not cut across two sheets, and a heading is not left
  // alone at the foot of one.
  assert.match(text, /figure, \.way, \.key__row, \.resort, \.flag \{ break-inside: avoid; \}/);
  assert.match(text, /h2, h3, \.part__head \{ break-after: avoid; \}/);
});

test('the page has its sections in order, each on its ground', () => {
  const html = source(join(ROOT, 'index.html'));
  const sections = [...html.matchAll(/<section id="([\w-]+)" class="([^"]+)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(sections.map((s) => s[0]), ['top', 'route', 'runs', 'plan', 'look', 'key', 'apps', 'resorts', 'open']);
  assert.equal((html.match(/<section\b/g) ?? []).length, sections.length, 'every section has an id');
  // A rhythm of grounds, not one sheet: the sky, the body, the sky again.
  const ground = (cls) => (/part--ink/.test(cls) ? 'ink' : 'deep');
  assert.deepEqual(sections.map((s) => ground(s[1])), ['deep', 'ink', 'ink', 'ink', 'deep', 'deep', 'ink', 'ink', 'deep']);
  // One headline, and one heading for each section after it.
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
  const names = sections.map(([id]) => section(html, id).match(/<h[12]>(?:<span[^>]*><\/span>)*([^<]+)<\/h[12]>/)?.[1]);
  assert.deepEqual(names, [
    'Get more out of your day on the mountain',
    'The way there, marked on the mountain',
    'Know the run before you load the chair',
    'Plan the day in a sentence',
    'Look around before you drop in',
    'The whole day, not only the runs',
    'Where it runs',
    'Resorts',
    'Plan tomorrow tonight',
  ]);
  // Three of the headings had one shape ("Know ... before ...", twice
  // with "Know"); two is the most that share it now (review, 2026-12-18).
  assert.ok(names.filter((n) => / before /.test(n)).length <= 2, 'headings of one shape');
  assert.equal(names.filter((n) => /^Know /.test(n)).length, 1);
  // A menu link is named for what it lands on. "Map key" promised a key
  // the page never introduces, above a heading that says "The whole day".
  assert.match(html, /<a href="#key">The whole day<\/a>/);
  assert.match(section(html, 'key'), /<h2>(?:<span[^>]*><\/span>)*The whole day, /);
  assert.doesNotMatch(html, /map key/i);
  // The menu's three places exist, and the page is not kept from search
  // engines (the option it was built from was).
  for (const id of ['key', 'apps', 'resorts']) assert.match(html, new RegExp(`<a href="#${id}">`));
  for (const page of pages) assert.doesNotMatch(source(page), /noindex/i, relative(ROOT, page));
  // What other sites and search engines read is as it was.
  assert.match(html, /<link rel="canonical" href="https:\/\/getcornice\.com\/">/);
  for (const property of ['og:type', 'og:title', 'og:description', 'og:url', 'og:image']) assert.match(html, new RegExp(`<meta property="${property}" content="[^"]+">`));
  assert.match(html, /<link rel="icon" href="favicon\.png" type="image\/png">\s*<link rel="apple-touch-icon" href="apple-touch-icon\.png">/);
  // Both places an action is offered at the foot of the page work.
  const closing = section(html, 'open');
  assert.match(closing, /<a class="btn" href="https:\/\/app\.getcornice\.com">/);
  assert.match(closing, /<a href="#apps">Apple and Android betas<\/a>/);
});

// The page shows the product now: real captures of the redesigned app
// (the brief: "They must be real captures, never drawn or faked"). These
// checks cannot tell a real capture from a drawing, but they hold what
// can be held: the files are what the markup says, each is framed, each
// is described, and none shows the app without its server.
test('the captures of the app are present, framed and described', () => {
  const html = source(join(ROOT, 'index.html'));
  // A capture sits straight in its frame, or in a close-up window (.crop)
  // inside it.
  const shots = [...html.matchAll(/<div class="frame frame--(phone|desk)(?: frame--low)?">(?:<div class="crop crop--[\w-]+">)?<img src="(assets\/img\/(app-(phone|desk)-[\w-]+\.jpg))" alt="([^"]+)" width="(\d+)" height="(\d+)" loading="lazy">(?:<\/div>)?<\/div>/g)];
  // The phone's Directions is in the markup twice and on the page once:
  // "Your route" shows it on a narrow page and "The whole day" on a wide
  // one (see the test after this).
  assert.deepEqual(shots.map((m) => m[3]), [
    'app-desk-directions.jpg', 'app-phone-directions.jpg', 'app-phone-map.jpg', 'app-phone-run.jpg', 'app-phone-plan.jpg',
    'app-phone-directions.jpg', 'app-desk-map.jpg', 'app-desk-june.jpg', 'app-desk-brianhead.jpg',
  ]);
  // Every capture on the page is in a frame, and every capture in the
  // repo is on the page, so one that shows an offline line cannot sit
  // there waiting to be used.
  assert.equal(shots.length, (html.match(/assets\/img\/app-/g) ?? []).length, 'a capture outside a frame');
  const onDisk = readdirSync(join(ROOT, 'assets', 'img')).filter((n) => n.startsWith('app-')).sort();
  assert.deepEqual(onDisk, [...new Set(shots.map((m) => m[3]))].sort());
  for (const [, frame, src, , device, alt, width, height] of shots) {
    assert.equal(frame, device, `${src} is in the ${frame} frame`);
    // The markup gives each picture's real size, so nothing shifts as it loads.
    assert.deepEqual(jpegSize(join(ROOT, src)), { width: Number(width), height: Number(height) }, src);
    // A phone capture is 390 x 844 and a desktop one 1440 x 900, in shape.
    const shape = device === 'phone' ? 390 / 844 : 1440 / 900;
    assert.ok(Math.abs(Number(width) / Number(height) - shape) < 0.005, `${src} is not a ${device} screen`);
    assert.match(alt, device === 'phone' ? /^Cornice on a phone: / : /^Cornice in a desktop browser: /, src);
    assert.ok(alt.length >= 60, `${src}: the alt text says what the picture shows`);
  }
  // Each capture has a caption, or is named by the card it heads.
  assert.equal((html.match(/<figcaption class="caption">/g) ?? []).length, 4, 'route, runs, plan and the whole day');
  // A caption is a label, not a second telling of the picture with every
  // number in it, which gave the page a manual's voice (review,
  // 2026-12-18). The numbers are in the pictures, which can be read now,
  // and in the alt text.
  const captions = [...html.matchAll(/<figcaption class="caption">([^<]+)<\/figcaption>/g)].map((m) => m[1]);
  assert.deepEqual(captions, [
    'Main Lodge to Canyon Lodge, the easiest way.',
    'The map as it opens, and the card for Broadway, a blue square.',
    'Plan my day, filled in from that sentence.',
    'The same trip on a phone, each step numbered on the map.',
  ]);
  for (const caption of captions) assert.ok(caption.length <= 70, `"${caption}" is a label`);
  // The app was captured with its server offline. No picture is described
  // as showing, and no caption repeats, what the app says then.
  assert.doesNotMatch(html, /can't load|status unavailable|not avoided/i);
  // What the words beside a capture claim is what the capture shows.
  const route = section(html, 'route');
  assert.deepEqual([...route.matchAll(/<li><b>([^<]+)<\/b> <span>([^<]+)<\/span><\/li>/g)].map((m) => `${m[2]} ${m[1]}`), ['Easiest 43 min', 'Quicker 25 min', 'Fastest 24 min']);
  assert.match(route, /alt="[^"]*the six numbered steps of the easiest way drawn across the mountain"/);
  assert.match(section(html, 'runs'), /alt="[^"]*the card for Broadway, a blue square, raised over the map/);
  // The day in a sentence is, word for word, the sentence in the capture.
  const plan = section(html, 'plan');
  assert.match(plan, /<p class="plan__sentence">Blue day with friends, staying by Canyon, groomers please, no flats<\/p>/);
  assert.match(plan, /alt="[^"]*the Plan my day form with that sentence typed in, Friends chosen, and Blue chosen as the level for the least sure skier/);
  // No device art: a frame is a dark edge and a glow, with no fake status bar.
  assert.doesNotMatch(html, /notch|status-bar|statusbar|9:41/i);
  // And nothing invented about people: no testimonial, count or rating.
  assert.doesNotMatch(html, /<blockquote|testimonial|\b\d[\d,.]*\+? (?:skiers|users|downloads|people)\b|\bstars?\b/i);
});

// A 1280px screen drawn 350px wide is a thumbnail: the app's 11 to 14px
// words came out at 3 to 4px, under a caption that quoted them (review,
// 2026-12-18). So no desktop capture is shown whole on a narrow page.
test('a desktop capture is never a thumbnail: the phone stands in, or the frame moves in close', () => {
  const html = source(join(ROOT, 'index.html'));
  const css = styles();
  // Your route: both captures of the same trip are in the figure, the
  // desktop one first, and the stylesheet shows one or the other.
  const figure = section(html, 'route').match(/<figure class="route__media">[\s\S]*?<\/figure>/)[0];
  assert.match(figure, /^<figure class="route__media">\s*<div class="frame frame--desk"><img src="assets\/img\/app-desk-directions\.jpg"[^>]*><\/div>\s*<div class="frame frame--phone"><img src="assets\/img\/app-phone-directions\.jpg"[^>]*><\/div>\s*<figcaption/);
  assert.match(rule(css, '.route__media .frame--phone'), /display: none;/);
  const narrow = blocks(css, /@media \(max-width: 759px\) \{/).map((b) => b.text).join('\n');
  assert.match(narrow, /\.route__media \.frame--desk \{ display: none; \}\s*\.route__media \.frame--phone \{ display: block; \}/);
  // Over the same widths "The whole day" leaves its copy out, so the
  // phone's Directions is on the page once at any width. Both copies are
  // lazy, so the hidden one is not fetched.
  assert.match(narrow, /\.day__media \{ display: none; \}/);
  assert.equal((html.match(/<img src="assets\/img\/app-phone-directions\.jpg"[^>]* loading="lazy">/g) ?? []).length, 2);
  assert.equal((section(html, 'key').match(/app-phone-directions\.jpg/g) ?? []).length, 1);
  // The desktop capture has the sheet's whole width from 1000px, under
  // the words, not beside them.
  assert.match(css, /@media \(min-width: 1000px\) \{[^@]*\.route__media \{ grid-column: 1 \/ -1;/);
  // Resorts: the frame is a window onto the capture, which is drawn at
  // three quarters of its 1280px (960px) at every width, so the app's
  // 12px labels are 9px on a phone and on a desk alike.
  assert.match(rule(css, '.crop'), /position: relative; overflow: hidden; aspect-ratio: 7 \/ 5;/);
  const img = rule(css, '.crop img');
  assert.match(img, /width: 960px; max-width: none;/);
  assert.equal(960 / 1280, 0.75);
  // The window stops at the picture's edges (960 x 600 as drawn).
  assert.match(img, /left: clamp\(100% - 960px, 50% - var\(--cx\), 0px\); top: clamp\(100% - 600px, 50% - var\(--cy\), 0px\);/);
  const crops = [...html.matchAll(/<div class="crop crop--([\w-]+)"><img src="assets\/img\/(app-desk-[\w-]+\.jpg)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(crops, [['mammoth', 'app-desk-map.jpg'], ['june', 'app-desk-june.jpg'], ['brianhead', 'app-desk-brianhead.jpg']]);
  for (const [name] of crops) {
    const spot = rule(css, `.crop--${name}`).match(/--cx: (\d+)px; --cy: (\d+)px;/);
    assert.ok(spot, `${name} has a spot to keep in the middle`);
    // The spot is on the picture, far enough in that a phone's window
    // (348 x 383 at 390px) does not hit an edge and slide off it.
    assert.ok(Number(spot[1]) >= 174 && Number(spot[1]) <= 960 - 174, `${name}: x`);
    assert.ok(Number(spot[2]) >= 192 && Number(spot[2]) <= 600 - 192, `${name}: y`);
  }
  // An alt text names only what the narrowest window still shows, so it
  // no longer lists every lodge and lift.
  assert.doesNotMatch(section(html, 'resorts'), /alt="[^"]*(?:four lodges|J1, J2)/);
});

test('copy: each action has one name wherever it is offered', () => {
  const html = source(join(ROOT, 'index.html'));
  const named = (hrefStart) => [...html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)]
    .filter((m) => m[1].startsWith(hrefStart)).map((m) => m[2].replace(/<[^>]*>/g, '').trim());
  const map = named('https://app.getcornice.com');
  assert.ok(map.length >= 2);
  assert.deepEqual(new Set(map), new Set(['Open the map']));
  assert.deepEqual(named('mailto:support@getcornice.com?subject='), ['Ask for the Apple beta', 'Ask for the Android beta']);
  // One main button in the hero, and one link beside it.
  const hero = section(html, 'top');
  assert.equal((hero.match(/<a\b/g) ?? []).length, 2);
  assert.equal((hero.match(/class="btn"/g) ?? []).length, 1);
});

// The Apple beta is one TestFlight build for iPhone, iPad and Mac. The
// page used to call it "the iPhone beta" on its button, "iPhone and Mac"
// in one description and "iPhone, Mac" in another, so iPad and Mac owners
// were not told it was for them (review, 2026-12-17).
test('copy: the Apple beta is named one way, with all three devices', () => {
  for (const page of pages) {
    const html = readFileSync(page, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    // Wherever the devices are listed, iPad follows iPhone and Mac follows.
    for (const m of html.matchAll(/iPhone[^.<"]{0,30}/g)) {
      assert.match(m[0], /^iPhone, iPad(,| and) Mac/, `${relative(ROOT, page)}: "${m[0]}"`);
    }
    assert.doesNotMatch(html, /iPhone beta|iOS beta/);
  }
  const html = source(join(ROOT, 'index.html'));
  // The short name, on the hero's link and on the button it leads to.
  assert.match(section(html, 'top'), /<a href="#apps">Apple and Android betas<\/a>/);
  const apps = section(html, 'apps');
  assert.match(apps, /<h3>iPhone, iPad and Mac<\/h3>\s*<p class="status status--wait">By request, on TestFlight<\/p>/);
  assert.match(apps, />Ask for the Apple beta<\/a>/);
  // What the two phone apps share is said once, in full, not twice in a row.
  assert.equal((html.match(/with your blue dot on the 3D mountain/g) ?? []).length, 1);
});

// The app's map data comes from OpenStreetMap, which has the run on the
// hero's route as "Havent The Foggiest". The page gives it its name, and
// the tool that prints the trip does the same, so the two cannot drift.
test('copy: the run on the hero route has its apostrophe', () => {
  const html = source(join(ROOT, 'index.html'));
  const runs = [...section(html, 'top').match(/<ul class="scene__runs"[\s\S]*?<\/ul>/)[0].matchAll(/<\/svg>([^<]+)<\/li>/g)].map((m) => m[1]);
  assert.deepEqual(runs, ["Haven't the Foggiest", 'Sleepy Hollow', 'Lupin']);
  assert.doesNotMatch(html, /Havent/);
  const tool = readFileSync(join(ROOT, 'tools', 'hero', 'trip.mjs'), 'utf8');
  assert.match(tool, /export const SPELLING = \{ 'Havent The Foggiest': "Haven't the Foggiest" \};/);
});

test('the legend gives every entry a symbol, a name and a meaning', () => {
  const key = section(source(join(ROOT, 'index.html')), 'key');
  const rows = key.split('<div class="key__row">').slice(1);
  assert.ok(rows.length >= 6, 'a key, not a row of feature cards');
  for (const row of rows) {
    // The symbol is inside the dt, so the row stays a valid dt and dd pair.
    assert.match(row, /^\s*<dt><svg class="key__symbol"[^>]*aria-hidden="true"[^>]*>[\s\S]*<\/svg>([^<]+)<\/dt>\s*<dd>([^<]+)<\/dd>\s*<\/div>/, 'a drawn symbol, a name and what it means');
    // A meaning does not say its own name again (review, 2026-12-18).
    const [, name, meaning] = row.match(/<\/svg>([^<]+)<\/dt>\s*<dd>([^<]+)<\/dd>/);
    assert.ok(!meaning.includes(name), `"${name}" is named again in its own meaning`);
  }
  // One list, in one lifted panel, beside the phone's Directions.
  assert.equal((key.match(/<dl class="key">/g) ?? []).length, 1);
  assert.equal((key.match(/<\/dl>/g) ?? []).length, 1);
  assert.doesNotMatch(styles(), /break-before|break-inside: (?!avoid)|column-rule|(?:^|[\s;{])columns:/);
});

test('the legend draws its symbols at one size, with no tile, in two columns on a wide page', () => {
  // Six rounded-square icon tiles down a column are the stock feature
  // list (review, 2026-12-18). A printed map's legend draws the symbol
  // itself beside its name: each is a 28px drawing of the 24px grid.
  const html = source(join(ROOT, 'index.html'));
  const symbols = html.match(/<svg class="key__symbol"[^>]*>/g) ?? [];
  assert.equal(symbols.length, 6, 'six entries');
  for (const symbol of symbols) {
    assert.match(symbol, /viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"/, symbol);
  }
  const css = styles();
  const symbol = rule(css, '.key__symbol');
  assert.match(symbol, /width: 28px; height: 28px;/);
  assert.doesNotMatch(symbol, /background|border-radius|box-shadow/, 'no tile behind a symbol');
  // White line on the panel; the location dot keeps the map's blue.
  assert.match(rule(css, '.key__line'), /fill: none; stroke: var\(--white\); stroke-width: 2;/);
  assert.match(rule(css, '.key__here'), /fill: var\(--here\); stroke: var\(--white\)/);
  // Two columns from 1100px, set with a grid, each entry whole, with a
  // rule between the columns as between the rows.
  const wide = blocks(css, /@media \(min-width: 1100px\) \{/).map((b) => b.text).join('\n');
  assert.match(wide, /\.key \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
  assert.match(wide, /\.key__row:nth-child\(even\) \{ border-left: 1px solid var\(--rule\); \}/);
});

// The five screenshots of the app's old look are still in the repo, for
// whoever wants their names and sizes, but the page shows the new
// captures. And every fact the printed-map page gave is still given: the
// rows of its ten-entry key are sections and key rows now.
test('the old-look screenshots are kept but not shown, and the old page\'s facts stay on the page', () => {
  const html = source(join(ROOT, 'index.html'));
  for (const name of ['plan', 'runcard', 'directions', 'restrooms', 'together']) {
    assert.ok(existsSync(join(ROOT, 'assets', 'img', `${name}.jpg`)), `${name}.jpg was deleted`);
    assert.ok(!html.includes(`assets/img/${name}.jpg`), `${name}.jpg shows the old look`);
  }
  const facts = {
    top: [
      'Cornice is a 3D ski map for every level. It finds the easiest way down, the nearest lunch or restroom, and shows notes from skiers who know the runs. Starting with Mammoth, June Mountain and Brian Head.',
      '<p class="note">Soft groomers on skier\'s left until about 11.',
      'Terrain from USGS 3DEP lidar elevation; runs and lifts &copy; OpenStreetMap contributors.',
    ],
    route: ['Pick where you are and where you want to be. Cornice marks the easiest or the fastest way, riding lifts where it helps and leaving out what is closed. It also shows the ways down from any chair.'],
    runs: [
      'Each run shows its difficulty, which way it faces, its steepest pitch, its flat stretches and its trees, so you can tell a gentle green from a steep one.',
      'Leave a note on a run, pin a stand of trees that skis well, rate a restroom or add a photo. Anyone can post, and a note shows once it has been reviewed.',
    ],
    plan: ['Set the level for the least sure skier and the plan never goes above it. Save the plan, or send it to a friend as a link.', 'Blue day with friends, staying by Canyon, groomers please, no flats'],
    look: ['Some spots on the Mammoth map open as 360 photos. Drag to see how steep it is and which way the signs point.'],
    key: [
      'With kids along: the restrooms you can ski to soonest and the nearest lodge, each with the easiest way there. It knows what is open right now.',
      'Partway through the day, Cornice picks laps from where you are.',
      'See your crew on the map and find a friend with one tap.',
      'The weather, the snow, what has been groomed and the wind at the summit.',
      'Lidar terrain in Winter, Summer or a painted Trail map, with every run and lift.',
      'At Mammoth, tap the Ski Patrol sign if someone is hurt. Cornice shows where you are, with the nearest run and lift, your elevation and GPS coordinates, what to tell patrol and their number to call. Your location stays on your phone.',
    ],
    apps: [
      'In any browser, or as an app while it is in beta.',
      'Mammoth, June Mountain and Brian Head, on a laptop, a tablet or a phone.',
      'Works with no signal on the lift, with your blue dot on the 3D mountain. Record my day keeps the runs you skied on your phone, and a recorded day opens on your Mac or the website. The Mac version needs Apple silicon.',
      'The same map with no signal, on an Android phone. Record my day works with the screen locked. Needs Android 10 or later.',
      'To join, send us your email address. We reply with an invite to install Cornice through TestFlight, Apple\'s app for betas.',
      'To join, send us the Google account your Play Store uses. We add it to the testers and send you a link. Open it on your phone, tap Become a tester, then install Cornice from Google Play.',
    ],
    resorts: ['Three mountains so far.'],
    open: ['A big screen is the place to plan the day the night before. The map opens in any browser.'],
  };
  for (const [id, sentences] of Object.entries(facts)) {
    const part = section(html, id);
    for (const sentence of sentences) assert.ok(part.includes(sentence), `#${id} lost: ${sentence}`);
  }
  // Said once: each of these was on the page twice, word for word
  // (review, 2026-12-18).
  for (const once of ['A big screen is the place to plan the day the night before', 'before you load the chair', 'Suggest my next run']) {
    assert.equal(html.split(once).length - 1, 1, `"${once}" is said once`);
  }
  assert.match(html, /<footer[\s\S]*Cornice is an independent hobby project\. It is not made, endorsed or supported by any ski resort or its owner\. Lift and run status is unofficial\./);
});

// Mammoth, June and Brian Head are on the public site (publicResorts in
// the app's resorts.json; Brian Head joined on 2026-12-24), so only they
// are "In Cornice now". What each card
// says is what the app's own table and its capture give; see the comment
// over the section in index.html.
test('resorts: three mountains with a capture each, and the rest as coming next', () => {
  const resorts = section(source(join(ROOT, 'index.html')), 'resorts');
  const cards = resorts.split('<article class="resort">').slice(1).map((c) => c.slice(0, c.indexOf('</article>')));
  assert.equal(cards.length, 3);
  const read = (card) => ({
    shot: card.match(/<div class="frame frame--desk"><div class="crop crop--[\w-]+"><img src="assets\/img\/([\w-]+\.jpg)"/)?.[1],
    name: card.match(/<h3>([^<]+)<\/h3>\s*<p class="status">In Cornice now<\/p>/)?.[1],
    facts: [...card.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]),
  });
  assert.deepEqual(read(cards[0]), {
    shot: 'app-desk-map.jpg',
    name: 'Mammoth',
    facts: ['Summit at 11,057 ft', 'Main Lodge, Canyon Lodge, Eagle Lodge and The Mill', '360 photos and the Ski Patrol sign', 'On the web and in the phone apps'],
  });
  assert.deepEqual(read(cards[1]), {
    shot: 'app-desk-june.jpg',
    name: 'June Mountain',
    facts: ['Summit at 10,137 ft', 'June Mountain Lodge and June Meadows Chalet', 'On the web and in the phone apps'],
  });
  // Brian Head's card says what the app does not have there, as well as
  // what it has: no live status (the resort does not allow its page to be
  // read for skiers, so the app links to it), and no phone build yet.
  assert.deepEqual(read(cards[2]), {
    shot: 'app-desk-brianhead.jpg',
    name: 'Brian Head',
    facts: ['Summit at 10,989 ft', 'Navajo Lodge and Giant Steps Lodge', "No live lift status. Cornice links to the resort's report instead.", 'On the web now, in the phone apps with the next beta build'],
  });
  // It has no photos on its map, so the card names none.
  assert.doesNotMatch(cards[2], /photo|360/i);
  // Each summit height is the one on the app's sign in that card's capture.
  for (const [card, height] of [[cards[0], '11,057 ft'], [cards[1], '10,137 ft'], [cards[2], '10,989 ft']]) {
    assert.match(card, new RegExp(`alt="[^"]*the summit sign at ${height}"`));
  }
  const next = [...resorts.match(/<ul class="next__list">[\s\S]*?<\/ul>/)[0].matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]);
  assert.deepEqual(next, ['Palisades Tahoe', 'Telluride', 'Snow Valley', 'Sun Valley', 'Big Sky', 'Big Bear']);
  assert.match(resorts, /<h3>Coming next<\/h3>/);
  // A mountain with a card is not also one still to come.
  for (const card of cards) assert.ok(!next.includes(read(card).name), `${read(card).name} is on a card and under Coming next`);
  // The sentences that list the mountains name the ones with cards, in
  // the cards' order.
  const names = cards.map((card) => read(card).name);
  const listed = `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  const page = source(join(ROOT, 'index.html'));
  assert.ok(page.includes(`Starting with ${listed}.</p>`), 'the first paragraph lists the mountains with cards');
  assert.ok(page.includes(`<p class="way__what">${listed}, on a laptop, a tablet or a phone.</p>`), 'the Any browser line lists them too');
  assert.match(page, new RegExp(`<meta name="description" content="[^"]*Starting with ${listed}\\. `));
  assert.doesNotMatch(page.replace(/<!--[\s\S]*?-->/g, ''), /Mammoth and June/);
  // Three cards in two columns: the odd one out has the row to itself,
  // with its capture the size of the ones above (the same column gap as
  // .resorts) and its words beside it.
  const css = styles();
  assert.match(rule(css, '.resorts'), /gap: 48px 40px;/);
  // The rule must sit inside the 860px block: on a phone it would stand a
  // capture and its words side by side. Every line of a block is indented
  // and the block's own closing brace is not, so matching only indented
  // lines from the block's opening keeps the search inside it.
  assert.match(css, /@media \(min-width: 860px\) \{\n(?: {2}.*\n)*? {2}\.resort:last-child:nth-child\(odd\) \{ grid-column: 1 \/ -1; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: 32px 40px; align-items: end; \}\n/);
  // The mountains to come are a plain row of names. Each had a hollow ring
  // before it, and seven of those in a row read as radio buttons nobody
  // had picked (review, 2026-12-18).
  assert.doesNotMatch(styles(), /\.next__list li/);
});

// Links to the old page's sections are out in the world (#versions was
// its "Web or app" menu link). Each id lives on in the section that took
// its place, so an old link still lands on the right part of the page.
test('the old section anchors still land', () => {
  const html = source(join(ROOT, 'index.html'));
  for (const [old, now] of [['features', 'key'], ['who', 'key'], ['versions', 'apps'], ['android', 'apps']]) {
    assert.equal((html.match(new RegExp(`id="${old}"`, 'g')) ?? []).length, 1, `one #${old}`);
    assert.match(section(html, now), new RegExp(`id="${old}"`), `#${old} is in #${now}`);
  }
  // No id is used twice anywhere on a page.
  for (const page of pages) {
    const ids = [...source(page).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(ids).size, ids.length, `${relative(ROOT, page)} repeats an id`);
  }
});

// The headline promises notes from skiers, so three sit on the hero map.
// They are examples, and must stay honest ones.
test('the hero map carries three example notes, each with its pin', () => {
  const html = source(join(ROOT, 'index.html'));
  const hero = section(html, 'top');
  const notes = [...hero.matchAll(/<li class="flag flag--(\w+)">\s*<p class="flag__on">(?:<svg[\s\S]*?<\/svg>)([^<]+)<\/p>\s*<p class="note">([\s\S]*?)<\/p>\s*<\/li>/g)];
  // In the order their pins stand across the map, left to right, which is
  // the order they are numbered in where they are listed under it.
  assert.deepEqual(notes.map((n) => n[1]), ['solitude', 'hollow', 'trees']);
  assert.match(hero, /<ul class="scene__notes" aria-label="Example notes from skiers">/);
  assert.match(hero, /<figcaption class="wrap caption scene__caption">[^<]*The three notes are examples of what skiers leave on the map\./);
  for (const [, , on, words] of notes) {
    assert.ok(on.trim().length > 0);
    // Written as a skier writes: short, and nothing made up about who
    // wrote it or how it was rated. No names, dates, stars or counts.
    const text = words.replace(/<[^>]*>/g, '');
    assert.ok(text.length >= 30 && text.length <= 110, `"${text}" is ${text.length} characters`);
    assert.doesNotMatch(text, /\b(20\d\d|stars?|ratings?|reviews?|%|\d+ (skiers|people))\b/i);
  }
  // An example must not say what the app's own data denies. The Solitude
  // note spoke of a flat runout; the app's runs.json gives Solitude no
  // flat stretch and Sleepy Hollow one (review, 2026-12-18). So only the
  // Sleepy Hollow note speaks of flat ground.
  assert.deepEqual(notes.filter((n) => /\bflats?\b|runout/i.test(n[3])).map((n) => n[1]), ['hollow']);
  // The pinned spot uses one of the app's own verdicts (spots.js RATINGS).
  assert.match(notes[2][3], /^<b>Skis well\.<\/b> /);
  // Every note has a pin on the map and stands on it: the pin's place (a
  // percentage of the 1440 x 620 art) and the note's --px and --py (the
  // art's pixels) are the same spot.
  const css = styles();
  const across = [];
  for (const [, name] of notes) {
    assert.equal((hero.match(new RegExp(`class="scene__pin scene__pin--${name}"`, 'g')) ?? []).length, 1, `a pin for ${name}`);
    const pin = css.match(new RegExp(`\\.scene__pin--${name} \\{ left: ([\\d.]+)%; top: ([\\d.]+)%; \\}`));
    const flag = css.match(new RegExp(`\\.flag--${name} \\{ --px: (\\d+); --py: (\\d+);`));
    assert.ok(pin && flag, `${name} is placed`);
    assert.ok(Math.abs(Number(pin[1]) - (Number(flag[1]) / 1440) * 100) < 0.01, `${name}: x`);
    assert.ok(Math.abs(Number(pin[2]) - (Number(flag[2]) / 620) * 100) < 0.01, `${name}: y`);
    across.push(Number(pin[1]));
  }
  assert.deepEqual(across, [...across].sort((a, b) => a - b), 'the notes follow their pins across the map');
  // On paper, in ink, at reading size: the note takes its sheet's size
  // and color, not a caption's.
  assert.doesNotMatch(rule(css, '.note'), /font-size|color/);
  assert.match(rule(css, '.flag'), /font-size: 1rem;/);
});

// Where the notes are listed under the map nothing tied a note to its pin
// (review, 2026-12-18). There each pin carries a number and its note
// leads with the same one; where a note stands on its pin, on a stem,
// neither is numbered.
test('under the map, each note and its pin share a number', () => {
  const html = source(join(ROOT, 'index.html'));
  const hero = section(html, 'top');
  const css = styles();
  // The pins are numbered in the markup, in the order of the notes.
  const order = [...hero.matchAll(/<li class="flag flag--(\w+)">/g)].map((m) => m[1]);
  const pins = [...hero.matchAll(/<svg class="scene__pin scene__pin--(\w+)"[^>]*aria-hidden="true">[\s\S]*?<text class="pin__n" x="10" y="14">(\d)<\/text><\/svg>/g)].map((m) => [m[1], Number(m[2])]);
  assert.deepEqual(pins, order.map((name, i) => [name, i + 1]));
  // The notes count themselves, so a note's number is its place in the list.
  assert.match(rule(css, '.scene__notes'), /counter-reset: note;/);
  assert.match(rule(css, '.flag'), /counter-increment: note;/);
  assert.match(rule(css, '.flag__on::before'), /content: counter\(note\);[^}]*border: 2px solid var\(--paper-ink\); border-radius: var\(--radius-sm\);/);
  // By default the pin shows its number, not its two lines of writing.
  assert.match(rule(css, '.pin__line'), /display: none;/);
  assert.match(rule(css, '.pin__n'), /fill: var\(--paper-ink\);/);
  // Where the notes are planted on their pins the numbers go.
  const wide = blocks(css, /@media \(min-width: 1280px\) \{/)[0].text;
  assert.match(wide, /\.pin__line \{ display: inline; \}\s*\.pin__n \{ display: none; \}/);
  assert.match(wide, /\.flag__on::before \{ content: none; \}/);
});

// From 1100 to about 1250px the Solitude note stood on a corner of the
// main button, and the Sleepy Hollow note on the start of the lodge's
// sign (review, 2026-12-18). The notes are planted only from 1280px, and
// these sums hold them clear of both at every width from there up, in
// the tall window and in the short one. They use what a render measures:
// a two-line note is 96px tall and the lodge's sign 174px wide (180 here,
// to be safe); tools are not needed to rerun them, only the stylesheet.
test('the planted notes stay clear of the main button and the lodge sign', () => {
  const css = styles();
  const html = source(join(ROOT, 'index.html'));
  // No narrower page plants them.
  for (const block of blocks(css, /@media \(min-width: (\d+)px\)[^{]*\{/)) {
    const from = Number(block.text.match(/min-width: (\d+)px/)[1]);
    if (/\.flag \{[^}]*position: absolute/.test(block.text)) assert.ok(from >= 1280, `notes planted from ${from}px`);
  }
  // The Solitude note must fit on two lines of its 244px sheet for the
  // 96px to hold: about 30 characters a line.
  const solitude = section(html, 'top').match(/<li class="flag flag--solitude">[\s\S]*?<p class="note">([^<]+)<\/p>/)[1];
  assert.ok(solitude.length <= 50, `the Solitude note is ${solitude.length} characters`);
  const num = (text, re) => Number(text.match(re)[1]);
  const tall = blocks(css, /@media \(min-width: 1280px\) \{/)[0].text;
  const short = blocks(css, /@media \(min-width: 1280px\) and \(max-height: 880px\)[^{]*\{/)[0].text;
  // A clamp(min, a - b vw, max) as a function of the window's width.
  const pull = (text) => {
    const m = text.match(/\.scene \{[^}]*margin-top: clamp\((-?[\d.]+)px, ([\d.]+)px - ([\d.]+)vw, (-?[\d.]+)px\);/);
    assert.ok(m, 'the scene is pulled up by a clamp');
    return (w) => Math.min(Math.max(Number(m[2]) - (Number(m[3]) * w) / 100, Number(m[1])), Number(m[4]));
  };
  const windows = [
    { name: 'tall', top: pull(tall), wx: num(tall, /--wx: (\d+);/), wy: num(tall, /--wy: (\d+);/), ww: num(tall, /--ww: (\d+);/) },
    { name: 'short', top: pull(short), wx: num(short, /--wx: (\d+);/), wy: num(tall, /--wy: (\d+);/), ww: num(short, /--ww: (\d+);/) },
  ];
  const pin = (name) => ({ x: num(tall, new RegExp(`\\.flag--${name} \\{ --px: (\\d+);`)), y: num(tall, new RegExp(`\\.flag--${name} \\{ --px: \\d+; --py: (\\d+);`)), dx: num(tall, new RegExp(`\\.flag--${name} \\{[^}]*--dx: (\\d+)px;`)) });
  const [sol, hol] = [pin('solitude'), pin('hollow')];
  assert.match(tall, /\.flag \{ --stem: 30px;[^}]*width: 244px;/);
  // The lodge's sign ends 21.806% in from the art's right edge.
  const signRight = 1440 * (1 - num(css, /\.scene__sign--lodge \{ right: ([\d.]+)%;/) / 100);
  // The stage is the window's width, up to 1840px.
  assert.match(rule(css, '.scene__stage'), /max-width: 1840px;/);
  for (const win of windows) {
    for (let w = 1280; w <= 2560; w += 20) {
      const scale = Math.min(w, 1840) / win.ww;
      // The action row ends where the scene's own box would begin, so the
      // note's top, measured from there, is the pull-up (negative) plus
      // the pin's drop into the stage, less the stem and the sheet.
      const clear = win.top(w) + (sol.y - win.wy) * scale - 30 - 96;
      assert.ok(clear >= 24, `${win.name} window, ${w}px: the Solitude note is ${clear.toFixed(0)}px under the action row`);
      const noteRight = (hol.x - win.wx) * scale - hol.dx + 244;
      const signLeft = (signRight - win.wx) * scale - 180;
      assert.ok(signLeft - noteRight >= 16, `${win.name} window, ${w}px: Sleepy Hollow is ${(signLeft - noteRight).toFixed(0)}px from the lodge sign`);
    }
  }
});

// On a laptop the end of the route (the lodge, the minutes, the trip's
// numbers) was below the first screen: at 1280 x 720 only the top 150px
// of the route showed (review, 2026-12-18).
test('a short, wide window gets a shorter hero, so the route ends in the first screen', () => {
  const css = styles();
  const short = blocks(css, /@media \(min-width: 1280px\) and \(max-height: 880px\), \(min-width: 1600px\) and \(max-height: 1010px\) \{/);
  assert.equal(short.length, 1);
  const text = short[0].text;
  // Less air, a headline that follows the window's height, and a wider
  // window onto the art, which makes the scene shorter.
  assert.match(text, /\.hero \{ padding-top: 20px; \}/);
  assert.match(text, /\.hero h1 \{ font-size: clamp\(3\.25rem, 8vh, 4\.25rem\); \}/);
  assert.match(text, /\.scene__stage \{ --wx: 135; --ww: 1290; \}/);
  // The same middle of the art as the tall window's (200 + 1160 / 2).
  assert.equal(135 + 1290 / 2, 200 + 1160 / 2);
  // The sum for 1280 x 720, with what a render measures: the header is
  // 68px, the headline two lines, the lede two lines of 27.5px. The
  // lodge's sign hangs at 88.404% of the art's 620px and is 32px tall.
  const h1 = Math.min(Math.max(3.25 * 16, 0.08 * 720), 4.25 * 16);
  const textBottom = 68 + 20 + 2 * h1 * 1.02 + 16 + 2 * 27.5;
  const pull = Number(text.match(/margin-top: clamp\(-?[\d.]+px, ([\d.]+)px - ([\d.]+)vw/)[1]) - (Number(text.match(/px - ([\d.]+)vw/)[1]) * 1280) / 100;
  const sign = textBottom + pull + ((0.88404 * 620 - 80) * 1280) / 1290 + 32;
  assert.ok(sign <= 720, `the lodge's sign ends at ${sign.toFixed(0)}px of 720`);
});

test('the hero trip gives its three numbers as a facts block', () => {
  const hero = section(source(join(ROOT, 'index.html')), 'top');
  const facts = [...hero.matchAll(/<li><b>([^<]+)<\/b> <span>([^<]+)<\/span><\/li>/g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(facts, ['12 min in all', '1.8 mi of skiing', '1,997 ft down']);
  // The same minutes as the lodge's sign board on the map.
  assert.match(hero, /Eagle Lodge, 12 min</);
  const css = styles();
  assert.match(rule(css, '.facts'), /border-radius: var\(--radius\); background: var\(--inset\)/);
  assert.match(rule(css, '.facts b'), /font-size: 1\.125rem; font-weight: 800/);
  assert.match(rule(css, '.facts span'), /font-size: 0\.875rem;[^}]*color: var\(--soft\)/);
});

test('on a phone the map is in the first screen', () => {
  // The header's three in-page links took a second row and the action row
  // came before the map, so the map started below the fold (review,
  // 2026-12-17). Up to 720px the links go, and the map follows the lede.
  const css = styles();
  assert.match(css, /@media \(max-width: 720px\) \{ \.site-nav a:not\(\.btn\) \{ display: none; \} \}/);
  assert.doesNotMatch(css, /\.site-nav__open \{ display: none/, 'the header keeps the button');
  const phone = css.match(/@media \(max-width: 720px\) \{\s*\.hero \{[\s\S]*?\n\}/)[0];
  assert.match(phone, /\.hero__text, \.hero__say \{ display: contents; \}/);
  // The scene's own rule comes later in the file, so the phone's rule
  // has to outrank it or its margins are lost.
  assert.match(phone, /\.hero \.scene \{ order: 1; margin-top: 8px; padding-bottom: 8px; \}/);
  assert.ok(css.indexOf('\n.scene {') > css.indexOf(phone), 'the scene rule follows the phone block');
  assert.match(phone, /\.hero \.hero__actions \{ order: 2;/);
  // The wrappers step aside, so each piece takes the sheet's margin itself.
  assert.match(phone, /\.hero h1, \.hero \.lede, \.hero \.hero__actions \{ margin-inline: var\(--gutter\); \}/);
  // The header's button is the map's, on both pages.
  for (const page of pages) {
    assert.match(source(page), /<nav class="site-nav" aria-label="Main">[\s\S]*?<a class="btn btn--small[^"]*" href="https:\/\/app\.getcornice\.com">Open the map<\/a>\s*<\/nav>/);
  }
});

test('where it runs: three ways in, each with a name, one status mark and what to do', () => {
  const html = source(join(ROOT, 'index.html'));
  const apps = section(html, 'apps');
  const ways = apps.split(/<div(?: id="android")? class="way"(?: tabindex="-1")?>/).slice(1);
  assert.equal(ways.length, 3);
  for (const way of ways) {
    assert.match(way, /^\s*<div class="way__name">\s*<h3>[^<]+<\/h3>\s*<p class="status(?: status--wait)?">[^<]+<\/p>/);
    assert.equal((way.match(/class="btn(?: btn--plain)?"/g) ?? []).length, 1, 'one action in each row');
  }
  // A white dot is open now; a pencil dot is not open to everyone yet. It
  // was a hollow ring, which read as an unticked radio button (review,
  // 2026-12-18), so no mark on the page is a ring.
  assert.deepEqual([...apps.matchAll(/<p class="(status(?: status--wait)?)">([^<]+)</g)].map((m) => `${m[1]}: ${m[2]}`),
    ['status: Open to everyone', 'status status--wait: By request, on TestFlight', 'status status--wait: By request, on Google Play']);
  const css = styles();
  assert.match(rule(css, '.status::before'), /width: 10px; height: 10px; border-radius: 50%; background: var\(--white\);/);
  assert.equal(rule(css, '.status--wait::before').trim(), 'background: var(--edge);');
  assert.doesNotMatch(css, /status--ring|::before \{[^}]*border: 2px solid var\(--edge\)/);
  assert.doesNotMatch(source(join(ROOT, 'index.html')), /status--ring/);
  // No dashed rules or boxes: they read as an unticked to-do list.
  assert.doesNotMatch(css, /dashed/);
  // Descriptions are one color, the pencil, in the key and in the rows.
  assert.match(rule(css, '.key dd'), /color: var\(--soft\)/);
  assert.match(rule(css, '.way__what'), /color: var\(--soft\)/);
});

test('the focus ring shows on every ground, and over the photos', () => {
  const css = styles();
  assert.match(css, /:focus-visible \{ outline: 3px solid var\(--white\); outline-offset: 3px; \}/);
  // No rule takes the ring away, except the Android row, which only takes
  // focus from a jump to it and is not a control.
  const removed = [...css.matchAll(/([^{}]+)\{[^{}]*outline: (?:none|0)[^{}]*\}/g)].map((m) => m[1].trim());
  assert.deepEqual(removed, ['#android']);
  // Over a photo one color is not enough. The view's ring goes inside its
  // edge and is doubled, white outside and ink inside.
  assert.match(rule(css, '.look__view:focus-visible'), /outline: 3px solid var\(--white\); outline-offset: -3px;/);
  assert.match(rule(css, '.look__view:focus-visible::after'), /inset: 3px;[^}]*border: 3px solid var\(--deep\); border-radius: calc\(var\(--radius-panel\) - 3px\)/);
  // A sign board keeps the white ring and fills the gap inside it with
  // the ground, so one of the two always shows.
  assert.equal(rule(css, '.look__sign:focus-visible').trim(), 'box-shadow: 0 0 0 3px var(--deep);');
  assert.equal((css.match(/box-shadow: 0 0 0 3px var\(--deep\)/g) ?? []).length, 1, 'the focus fill is used once');
  assert.ok(contrast(token(css, '--white'), '#384870') >= 3, 'white against the darkest of a photo');
  assert.ok(contrast(token(css, '--deep'), '#e8eef4') >= 3, 'the ground against snow');
  // A board's own edge holds against snow and rock in either state.
  assert.match(rule(css, '.look__sign::before'), /background: var\(--edge\);/);
  assert.match(rule(css, '.look__sign[aria-pressed="true"]::before'), /background: var\(--deep\);/);
  // The brand icon sits in a tile with the small corner; on this ground
  // it needs no drawn edge (the old page's grey stock did).
  assert.match(rule(css, '.brand img'), /width: 36px; height: 36px; border-radius: var\(--radius-sm\);/);
});

test('the privacy page wears the same look and says what the site collects', () => {
  // Its text sits on the same sheet (.wrap) as the header and footer.
  const html = source(join(ROOT, 'privacy', 'index.html'));
  assert.match(html, /<main id="main" class="prose wrap">/);
  // Two links come before the text (the name and the button), so the
  // page has the home page's skip link.
  assert.match(html, /<body>\s*<a class="skip" href="#main">Skip to the content<\/a>/);
  // The same header and footer construction as the home page.
  assert.match(html, /<header class="site-header">\s*<div class="wrap site-header__in">\s*<a class="brand" href="\.\.\/">/);
  assert.match(html, /<footer class="site-footer">\s*<div class="wrap site-footer__in">/);
  assert.match(html, /<link rel="stylesheet" href="\.\.\/style\.css">/);
  const css = styles();
  assert.doesNotMatch(rule(css, '.prose'), /width|margin/, 'the sheet (.wrap) sets the edge, not .prose');
  assert.match(css, /\.prose > \* \{ max-width: 680px; \}/);
  // Headings white, running text pencil: both pass AA on the ground (see
  // the contrast test), and neither is set in a color of its own.
  assert.match(css, /\.prose p:not\(\.caption\) \{ color: var\(--soft\); \}/);
  // Every statement, so a change to what the site collects is made on purpose.
  const text = html.slice(html.indexOf('<main'), html.indexOf('</main>')).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(text, [
    'Privacy',
    'This page covers getcornice.com, the page that introduces Cornice. Last changed 21 December 2026.',
    'What this website collects',
    'Only what you type into the beta request form, and only when you press Send. No accounts, no cookies, no analytics and no advertising. The page loads its fonts and pictures from this site only, and nothing from anyone else.',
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
});

// The 360 photos (section #look, assets/js/look.js).

test('the 360 viewer is wired in, and a still stands in without the script', () => {
  const html = source(join(ROOT, 'index.html'));
  const look = section(html, 'look');
  // What look.js reaches for: the view with its still and its hint, the
  // signs, and the caption it rewrites.
  assert.match(look, /<div class="look__view"><img src="assets\/img\/look\/summit\.jpg" alt="[^"]+" width="1680" height="800" loading="lazy" draggable="false"><p class="look__hint" aria-hidden="true" hidden><\/p><\/div>/);
  assert.match(look, /<div class="look__signs" role="group" aria-label="Choose a 360 photo" hidden>/);
  assert.match(look, /<p class="look__caption caption" aria-live="polite">/);
  const js = readFileSync(join(ROOT, 'assets', 'js', 'look.js'), 'utf8');
  for (const hook of ['#look', '.look__view', '.look__hint', '.look__caption', '.look__sign', '.look__signs']) {
    assert.ok(js.includes(`'${hook}'`), `look.js no longer looks for ${hook}`);
  }
  // The script comes last, as a module, so the page is read before it runs.
  assert.match(html, /<\/footer>\s*<script type="module" src="assets\/js\/look\.js"><\/script>\s*<script type="module" src="assets\/js\/beta-form\.js"><\/script>\s*<\/body>/);
  // Without it: the signs and the hint stay hidden (they are the only
  // hidden things outside the beta request form, which is closed anyway),
  // the still fills the view, and the sentence about dragging has a way to
  // the app beside it.
  assert.equal((html.replace(/<dialog\b[\s\S]*?<\/dialog>/, '').match(/\shidden[\s>]/g) ?? []).length, 2);
  const css = styles();
  assert.match(css, /\[hidden\] \{ display: none !important; \}/);
  assert.match(rule(css, '.look__view img, .look__view canvas'), /position: absolute; inset: 0; width: 100%; height: 100%;/);
  assert.match(rule(css, '.look__view img'), /object-fit: cover/);
  assert.match(look, /Drag to see how steep it is and which way the signs point\./);
  assert.match(look, /<a href="https:\/\/app\.getcornice\.com">Open the map<\/a>/);
  // The view can be turned by touch without taking the page's scroll.
  assert.match(rule(css, '.look__view[tabindex]'), /cursor: grab; touch-action: pan-y pinch-zoom;/);
  // The boards are the page's: ink with white letters, the chosen one
  // paper with ink letters, each a 48px target.
  assert.match(rule(css, '.look__sign'), /min-height: 48px;[^}]*color: var\(--white\);/);
  assert.match(rule(css, '.look__sign[aria-pressed="true"]'), /color: var\(--paper-ink\);/);
  assert.match(rule(css, '.look__sign::after'), /background: var\(--deep\);/);
  assert.match(rule(css, '.look__sign[aria-pressed="true"]::after'), /background: var\(--paper\);/);
});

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
