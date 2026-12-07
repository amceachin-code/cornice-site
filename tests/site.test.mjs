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

  test(`${name}: loads nothing from another site, and runs no scripts`, () => {
    // The privacy page promises this. Links people click (a href) may leave
    // the site; things the browser fetches on its own may not.
    // rel="canonical" only names the page's address; the browser fetches nothing.
    const linkTags = (html.match(/<link\b[^>]*>/gi) ?? []).filter((t) => !/rel="canonical"/i.test(t));
    const linkHrefs = linkTags.map((t) => t.match(/\shref="([^"]*)"/i)?.[1]).filter(Boolean);
    const fetched = [...linkHrefs, ...attrValues(html, 'img', 'src')];
    for (const url of fetched) assert.ok(!isExternal(url), `${url} is loaded from another site`);
    assert.doesNotMatch(html, /<script\b/i, 'the site promises no scripts');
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
