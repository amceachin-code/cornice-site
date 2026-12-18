/**
 * Checks for the getcornice.com static site. Run with `npm test` (Node 20+,
 * no dependencies).
 *
 * The page makes promises (it loads nothing from other sites, it says it is
 * unofficial) and links to files that are easy to rename or forget. These
 * tests hold the pages to those promises so a careless edit fails in CI
 * instead of on the live site. They also hold the look (the "trail legend:"
 * tests): the palette, the one typeface, and the things the page does
 * without.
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
    assert.doesNotMatch(svg, /\u2014/, `${name} has an em dash`);
  }
});

// The hero has one button (Open the map) and one link down to #apps, where
// each phone beta gets its sentence of explaining. So the TestFlight public
// link appears once, in the iPhone row, and no placeholder is left behind.
test('the TestFlight link is filled in, and sits in the Where it runs rows', () => {
  const html = source(join(ROOT, 'index.html'));
  assert.doesNotMatch(html, /REPLACE_ME/);
  const links = [...html.matchAll(/href="(https:\/\/testflight\.apple\.com\/join\/[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(links, ['https://testflight.apple.com/join/MHu7Kes2']);
  assert.ok(section(html, 'apps').includes(links[0]), 'the link is in #apps');
});

// Android is invite only (a Play internal test), so the page asks people to
// write in instead of linking to the store, where they would find nothing.
test('the Android beta asks for an email, and the hero link reaches it', () => {
  const html = source(join(ROOT, 'index.html'));
  // The hero's text link goes to #apps; the Android row is inside it and
  // keeps its own id, for links to #android that are already out there.
  assert.match(section(html, 'top'), /href="#apps"/);
  const apps = section(html, 'apps');
  assert.match(apps, /id="android"/);
  assert.match(apps, /href="mailto:support@getcornice\.com\?subject=Cornice%20Android%20beta&amp;body=/);
  assert.match(apps, /Or write to <a href="mailto:support@getcornice\.com">support@getcornice\.com<\/a>/, 'the address shows where mail links do nothing');
  assert.doesNotMatch(html, /play\.google\.com/);
});

// The Trail Legend look (2026-12-17). The page was told it "looks vibe
// coded": cream and terracotta, pills, soft shadows, uppercase labels over
// every block, a card grid. The first replacement (square corners, a 1.5px
// ink keyline round everything, no shadow at all) was then told it "looks
// too boxy and underdeveloped". The refined look sits between the two: a
// radius hierarchy, and two soft ink shadows in place of the keylines.
// These tests hold it in place, so a later edit cannot slide back to
// either one rule at a time. The values are the app's
// (mammoth-3d/web/src/style.css).

test('trail legend: the palette and the scales are the decided ones', () => {
  const css = styles();
  const want = {
    '--page': '#f2f4f1', '--paper': '#f2f4f1', '--card': '#ffffff', '--ink': '#1b2430',
    '--ink-soft': '#4e5a66', '--control-border': '#6b7480', '--route': '#ffd23f',
    '--line': '#c9cfcb', '--rule': '#e4e8e5', '--control-edge': '#b4bcc0', '--dur-fast': '120ms',
    // Shape, smallest to largest.
    '--radius-mark': '2px', '--radius-sm': '6px', '--radius': '12px', '--radius-btn': '14px', '--radius-panel': '16px',
    // Depth: a floating figure or panel, and the main button.
    '--shadow-float': '0 0 0 1px rgba(27, 36, 48, 0.10), 0 2px 4px rgba(27, 36, 48, 0.06), 0 10px 28px rgba(27, 36, 48, 0.14)',
    '--shadow-btn': '0 6px 14px rgba(27, 36, 48, 0.22)',
    '--sp-1': '4px', '--sp-2': '8px', '--sp-3': '12px', '--sp-4': '16px', '--sp-5': '24px', '--sp-6': '32px', '--sp-7': '48px',
  };
  for (const [name, value] of Object.entries(want)) assert.equal(token(css, name), value, name);
});

test('trail legend: text and control edges pass AA on both grounds', () => {
  const css = styles();
  const t = (name) => token(css, name);
  for (const ground of [t('--page'), t('--card')]) {
    assert.ok(contrast(t('--ink'), ground) >= 4.5, 'ink text');
    assert.ok(contrast(t('--ink-soft'), ground) >= 4.5, 'pencil text');
    assert.ok(contrast(t('--control-border'), ground) >= 3, 'a control edge');
  }
  assert.ok(contrast(t('--paper'), t('--ink')) >= 4.5, 'paper text on an ink button');
  assert.ok(contrast(t('--paper'), t('--ink-hover')) >= 4.5, 'and on a hovered one');
  assert.ok(contrast(t('--ink'), t('--tint')) >= 4.5, 'ink on a hovered white button');
});

test('trail legend: one typeface, Overpass, in three weights, and no font file left over', () => {
  const css = styles();
  const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.deepEqual(faces.map((f) => f.match(/font-family:\s*"([^"]+)"/)[1]), ['Overpass', 'Overpass', 'Overpass']);
  assert.deepEqual(faces.map((f) => f.match(/font-weight:\s*(\d+)/)[1]), ['400', '600', '800']);
  // Every weight the stylesheet asks for is one that ships.
  for (const m of css.matchAll(/font-weight:\s*(\d+)/g)) assert.ok(['400', '600', '800'].includes(m[1]), `weight ${m[1]} is not shipped`);
  const shipped = readdirSync(join(ROOT, 'assets', 'fonts')).sort();
  assert.deepEqual(shipped, ['LICENSE-overpass.txt', 'overpass-latin-400-normal.woff2', 'overpass-latin-600-normal.woff2', 'overpass-latin-800-normal.woff2']);
  // Each page preloads only a font that exists (the link test checks the file).
  assert.match(source(join(ROOT, 'index.html')), /rel="preload" href="assets\/fonts\/overpass-latin-800-normal\.woff2"/);
});

test('trail legend: no gradient, pill, uppercase label or tracked-out text', () => {
  const css = styles();
  assert.doesNotMatch(css, /gradient\(/, 'a gradient');
  assert.doesNotMatch(css, /text-transform/, 'an uppercase label');
  // Tracking is 0, except a headline pulled a little tighter.
  for (const m of css.matchAll(/letter-spacing:\s*([^;]+);/g)) assert.match(m[1], /^-/, `letter-spacing ${m[1]}`);
});

test('trail legend: corners come from the radius hierarchy, and none is a pill', () => {
  const css = styles();
  // Every corner is a token (or the inner layer of a sign board, which is
  // its token less the 1.5px edge), or 0 where a shape is square on
  // purpose. No lengths written in place, so nothing drifts off the scale.
  const one = String.raw`(?:var\(--radius(?:-\w+)?\)|calc\(var\(--radius(?:-\w+)?\) - 1\.5px\)|0)`;
  const allowed = new RegExp(`^${one}(?: ${one})*$`);
  const corners = [...css.matchAll(/border-radius:\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.ok(corners.length >= 10, 'the page is not square');
  for (const value of corners) assert.match(value, allowed, `border-radius ${value}`);
  // The scale itself: five steps that grow, and the largest is a panel's
  // 16px. A pill would need a radius of half a control's height (22px on
  // the smallest button) or more.
  const steps = ['--radius-mark', '--radius-sm', '--radius', '--radius-btn', '--radius-panel'].map((n) => parseFloat(token(css, n)));
  assert.deepEqual(steps, [...steps].sort((x, y) => x - y));
  assert.ok(steps.at(-1) <= 16);
  assert.equal((css.match(/--radius[\w-]*:/g) ?? []).length, steps.length, 'no other radius token');
  // A text button takes a button radius, a figure or panel the panel one.
  assert.match(css, /\.btn \{[^}]*border-radius: var\(--radius-btn\)/);
  assert.match(css, /\.btn--small \{[^}]*border-radius: var\(--radius\)/);
  for (const panel of ['.scene__sheet', '.key']) {
    assert.match(css, new RegExp(`\\${panel} \\{[^}]*border-radius: var\\(--radius-panel\\)`), `${panel} has the panel corner`);
  }
});

test('trail legend: depth is two soft ink shadows, and nothing has an ink keyline', () => {
  const css = styles();
  // The boxy first pass drew every edge as a 1.5px ink line.
  assert.doesNotMatch(css, /--keyline/);
  assert.doesNotMatch(css, /1\.5px solid var\(--ink\)/);
  // Shadows are the two tokens, or the inset edge a white control keeps.
  // No filter or text shadow, and no shadow written in place.
  assert.doesNotMatch(css, /drop-shadow|text-shadow/);
  const allowed = ['var(--shadow-float)', 'var(--shadow-btn)', 'none', 'inset 0 0 0 1.5px var(--control-edge)', 'inset 0 0 0 1.5px var(--control-border)'];
  for (const m of css.matchAll(/box-shadow:\s*([^;]+);/g)) assert.ok(allowed.includes(m[1].trim()), `box-shadow ${m[1]}`);
  // The shadow color is the ink (27, 36, 48), never brown or pure black,
  // and it stays soft: no layer darker than a quarter ink.
  const ink = token(css, '--ink');
  const rgb = [1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16)).join(', ');
  for (const name of ['--shadow-float', '--shadow-btn']) {
    const colors = [...token(css, name).matchAll(/rgba\(([^)]+)\)/g)].map((m) => m[1]);
    assert.ok(colors.length >= 1, name);
    for (const c of colors) {
      assert.ok(c.startsWith(`${rgb}, `), `${name} uses ${c}, not the ink`);
      assert.ok(parseFloat(c.split(',')[3]) <= 0.25, `${name} is too dark at ${c}`);
    }
  }
  assert.equal((css.match(/--shadow[\w-]*:/g) ?? []).length, 2, 'two levels of depth, no more');
  // The figure, the key and the note over the map float.
  for (const panel of ['.scene__sheet', '.key']) {
    assert.match(css, new RegExp(`\\${panel} \\{[^}]*box-shadow: var\\(--shadow-float\\)`), `${panel} floats`);
  }
  // Where forced colors drop shadows and fills, a real border draws the edge.
  assert.match(css, /@media \(forced-colors: active\) \{\s*\.btn, \.scene__sheet, \.scene__route, \.key, \.look__hint \{ border: 1px solid; \}/);
});

test('trail legend: the main button stands off the page, and a press puts it down', () => {
  const css = styles();
  assert.match(css, /\.btn \{[^}]*box-shadow: var\(--shadow-btn\)/);
  assert.match(css, /\.btn:active \{[^}]*box-shadow: none/, 'pressed: the shadow goes');
  // The quiet button has a drawn edge in place of the shadow, and keeps
  // an edge when pressed.
  assert.match(css, /\.btn--plain \{[^}]*box-shadow: inset 0 0 0 1\.5px var\(--control-edge\)/);
  assert.match(css, /\.btn--plain:active \{[^}]*box-shadow: inset 0 0 0 1\.5px var\(--control-border\)/);
  // Nothing lifts when pointed at: hover never moves or adds a shadow.
  for (const m of css.matchAll(/([^{}]*:hover[^{}]*)\{([^{}]*)\}/g)) {
    assert.doesNotMatch(m[2], /transform|box-shadow/, `${m[1].trim()} lifts on hover`);
  }
});

test('trail legend: highlighter marks the route, and is otherwise only a small mark', () => {
  const css = styles();
  // In the stylesheet: the token, and these uses. Adding one is a
  // decision, not a styling detail, so the list is exact: the route glyph
  // on the main button, the stroke under a pointed-at menu link, the route
  // swatch (in the map key and before the trip in the hero), and the bar
  // beside a skier's note.
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*var\(--route\)[^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]]);
  assert.deepEqual(rules.map((r) => r[0]), [
    '.btn__route',
    '.site-nav a:not(.btn):hover::after, .site-nav a:not(.btn):focus-visible::after',
    '.key__marker',
    '.note::before',
  ]);
  // Never text, never a control edge: it is only ever the stroke of a
  // drawn line or the fill of a small bar.
  for (const [selector, body] of rules) {
    const uses = [...body.matchAll(/([\w-]+):\s*var\(--route\)/g)].map((m) => m[1]);
    assert.equal(uses.length, 1, selector);
    assert.ok(['stroke', 'background'].includes(uses[0]), `${selector} uses it as ${uses[0]}`);
  }
  // Small: the stroke and the bar are 4px thick, with the mark radius.
  assert.match(css, /:focus-visible::after \{[^}]*width: 26px; height: 4px; border-radius: var\(--radius-mark\)/);
  assert.match(css, /\.note::before \{[^}]*width: 4px; border-radius: var\(--radius-mark\)/);
  assert.equal((css.match(/#ffd23f/gi) ?? []).length, 1, 'the hex is written once, as the token');
  for (const page of pages) assert.doesNotMatch(source(page), /ffd23f/i, 'no highlighter written into a page');
  // On the map: the route in the hero art, on its ink casing (yellow alone
  // is 1.4:1 on white snow). The casing is the wider line, drawn first.
  const svg = readFileSync(join(ROOT, 'assets', 'img', 'hero', 'runs.svg'), 'utf8');
  const route = svg.slice(svg.indexOf('<g class="route">'), svg.indexOf('</g>', svg.indexOf('<g class="route">')));
  const lines = [...route.matchAll(/stroke="(#[0-9a-f]+)" stroke-width="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]);
  assert.deepEqual(lines.map((l) => l[0]), [token(css, '--ink'), token(css, '--route')]);
  assert.ok(lines[0][1] > lines[1][1], 'the ink casing shows on both sides of the yellow');
  assert.equal((svg.match(/#ffd23f/g) ?? []).length, 1, 'the route is the only highlighter in the art');
  // The swatch is drawn the same way wherever it appears on the page: the
  // casing first, then the marker over it.
  const html = source(join(ROOT, 'index.html'));
  const swatches = html.match(/<path class="key__casing" d="([^"]+)"\/><path class="key__marker" d="\1"\/>/g) ?? [];
  assert.equal(swatches.length, (html.match(/key__marker/g) ?? []).length);
  assert.equal(swatches.length, 2, 'the map key, and the trip in the hero');
});

test('trail legend: drawn symbols have round ends and joins', () => {
  const css = styles();
  assert.doesNotMatch(css, /stroke-linecap:\s*(square|butt)/);
  assert.match(css, /\.key__line \{[^}]*stroke-linecap: round; stroke-linejoin: round/);
  // Every stroke-linecap in the stylesheet is round.
  for (const m of css.matchAll(/stroke-linecap:\s*([^;]+);/g)) assert.equal(m[1].trim(), 'round');
});

test('trail legend: the only motion that plays by itself is the route, drawn once', () => {
  // The stylesheet animates nothing, and its transitions (a button
  // answering a press) are off under reduced motion.
  const css = styles();
  assert.doesNotMatch(css, /@keyframes|animation/);
  const calm = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  assert.doesNotMatch(calm, /transition/, 'a transition outside the no-preference block');
  assert.match(css, /prefers-reduced-motion: reduce\) \{ html \{ scroll-behavior: auto/);
  // The hero route: one run of the draw, no loop. The finished route is
  // the resting state, so reduced motion (animation: none) and a browser
  // that does not animate pictures both show the whole route.
  const svg = readFileSync(join(ROOT, 'assets', 'img', 'hero', 'runs.svg'), 'utf8');
  const style = svg.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.doesNotMatch(style, /infinite/);
  assert.equal((style.match(/animation:/g) ?? []).length, 2, 'the draw, and its reduced-motion off switch');
  assert.match(style, /\.draw\{[^}]*stroke-dashoffset:0;animation:draw [\d.]+s [^;}]* 1 backwards\}/);
  assert.match(style, /@keyframes draw\{from\{stroke-dashoffset:1\}\}/);
  assert.match(style, /@media \(prefers-reduced-motion:reduce\)\{\.draw\{animation:none\}\}/);
  assert.equal((svg.match(/class="draw"/g) ?? []).length, 1);
});

test('copy: each action has one name wherever it is offered', () => {
  const html = source(join(ROOT, 'index.html'));
  const named = (hrefStart) => [...html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)]
    .filter((m) => m[1].startsWith(hrefStart)).map((m) => m[2].replace(/<[^>]*>/g, '').trim());
  const map = named('https://app.getcornice.com');
  assert.ok(map.length >= 2);
  assert.deepEqual(new Set(map), new Set(['Open the map']));
  assert.deepEqual(named('https://testflight.apple.com'), ['Get the iPhone beta']);
  assert.deepEqual(named('mailto:support@getcornice.com?subject='), ['Ask for an Android invite']);
  // One main button in the hero, and one link beside it.
  const hero = section(html, 'top');
  assert.equal((hero.match(/<a\b/g) ?? []).length, 2);
  assert.equal((hero.match(/class="btn"/g) ?? []).length, 1);
});

test('the map key gives every entry a symbol, a name and a meaning', () => {
  const key = section(source(join(ROOT, 'index.html')), 'key');
  const rows = key.split('<div class="key__row">').slice(1);
  assert.ok(rows.length >= 6, 'a key, not a row of feature cards');
  for (const row of rows) {
    // The symbol is inside the dt, so the row stays a valid dt and dd pair.
    assert.match(row, /^\s*<dt><svg class="key__symbol"[^>]*aria-hidden="true"[^>]*>[\s\S]*<\/svg>[^<]+<\/dt>\s*<dd>[^<]+<\/dd>\s*<\/div>/, 'a drawn symbol, a name and what it means');
  }
  // On a wide page the key runs down two columns, and the stylesheet names
  // the row that starts the second one. It must be the first row of the
  // second half, or one column runs long.
  const starts = styles().match(/\.key__row:nth-child\((\d+)\) \{ break-before: column; border-top: 0; \}/);
  assert.ok(starts, 'the stylesheet starts the second column');
  assert.equal(Number(starts[1]), Math.ceil(rows.length / 2) + 1);
});

// The five screenshots show the app's old look, so the page leaves them
// out until they are taken again (2026-12-17). The files stay, so whoever
// retakes them finds the names and sizes to match; and nothing that was
// said only in their captions is lost from the page.
test('the old-look screenshots are kept but not shown, and their facts stay on the page', () => {
  const html = source(join(ROOT, 'index.html'));
  for (const name of ['plan', 'runcard', 'directions', 'restrooms', 'together']) {
    assert.ok(existsSync(join(ROOT, 'assets', 'img', `${name}.jpg`)), `${name}.jpg was deleted`);
    assert.ok(!html.includes(`assets/img/${name}.jpg`), `${name}.jpg shows the old look`);
  }
  const key = section(html, 'key');
  assert.match(key, /Suggest my next run picks laps from where you are\./);
  assert.match(key, /<p class="note"><b>A note on Solitude<\/b> "Soft groomers on skier's left until about 11\./);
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
