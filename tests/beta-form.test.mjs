/**
 * The beta request form: its markup, the page script's checks and sending
 * (assets/js/beta-form.js), and the mail script (tools/beta-form/Code.gs),
 * which runs here with stand-ins for Google's services.
 *
 * How the pop-up behaves in a browser (opening, focus, Escape) is not
 * covered here, apart from keeping the thank-you until it has been seen;
 * check the rest by hand with `npm run serve`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { LIMITS, FAILED, checkRequest, sendRequest } from '../assets/js/beta-form.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const html = read('index.html');

const GOOD = { beta: 'android', name: 'Sam Skier', email: 'sam@example.com', interest: 'Crew map', extra: '' };

test('the form in the page has what the script reaches for', () => {
  assert.match(html, /<dialog id="beta-dialog" class="beta" aria-labelledby="beta-title">/);
  assert.match(html, /<form id="beta-form" class="beta__form" action="[^"]*" method="post" novalidate>/);
  for (const name of ['beta', 'name', 'email', 'interest', 'extra']) assert.match(html, new RegExp(`name="${name}"`), name);
  for (const id of ['beta-name-error', 'beta-email-error', 'beta-interest-error', 'beta-email-hint', 'beta-failed', 'beta-done', 'beta-done-email']) {
    assert.ok(html.includes(`id="${id}"`), `no #${id}`);
  }
  for (const name of Object.keys(LIMITS)) assert.match(html, new RegExp(`name="${name}"[^>]*maxlength="${LIMITS[name]}"`), name);
});

test('the email field reads out the Android hint only while the hint shows', () => {
  // A field reads out whatever its aria-describedby names, hidden or not.
  // The hint is for Android only, so the field names it only then: not in
  // the page as it loads (the hint is hidden there), and in the script
  // whenever the hint is shown or put away.
  assert.match(html, /<input id="beta-email"[^>]* aria-describedby="beta-email-error">\s*<p id="beta-email-hint" class="caption" hidden>/);
  const script = read('assets/js/beta-form.js');
  const showHint = script.slice(script.indexOf('function showHint()'), script.indexOf('function open('));
  assert.match(showHint, /hint\.hidden = form\.elements\.beta\.value !== 'android';/);
  assert.match(showHint, /form\.elements\.email\.setAttribute\('aria-describedby', hint\.hidden \? 'beta-email-error' : 'beta-email-hint beta-email-error'\);/);
});

test('the form sends to Google Apps Script or nowhere, and nothing secret is in the page', () => {
  const action = html.match(/<form id="beta-form"[^>]*\saction="([^"]*)"/)[1];
  // Not the /a/macros/<domain>/ form of the address: it asks visitors to sign in.
  assert.match(action, /^(|https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec)$/);
  assert.doesNotMatch(read('assets/js/beta-form.js'), /localStorage|sessionStorage|indexedDB|document\.cookie/);
});

test('a request is tidied, and what is wrong with it is said by field', () => {
  const { request, errors } = checkRequest({ ...GOOD, name: '  Sam Skier ', email: ' sam@example.com ' });
  assert.deepEqual(errors, {});
  assert.deepEqual(request, GOOD);
  assert.deepEqual(Object.keys(checkRequest({}).errors), ['name', 'email', 'interest']);
  for (const email of ['sam', 'sam@example', 'sam @example.com', 'a@example.com, b@example.com', '<a@example.com>']) {
    assert.ok(checkRequest({ ...GOOD, email }).errors.email, email);
  }
  for (const [field, limit] of Object.entries(LIMITS)) {
    const long = field === 'email' ? `${'a'.repeat(limit)}@example.com` : 'a'.repeat(limit + 1);
    assert.ok(checkRequest({ ...GOOD, [field]: long }).errors[field], field);
  }
  assert.equal(checkRequest({ ...GOOD, beta: 'windows' }).request.beta, 'apple');
});

/** A fetch that answers with `body`, and remembers what it was asked. */
function fetchAnswering(body) {
  const calls = [];
  const send = async (url, options) => {
    calls.push({ url, ...options });
    return { json: async () => JSON.parse(body) };
  };
  return { send, calls };
}

test('sending posts plain-text JSON without cookies, and only "ok" counts as sent', async () => {
  const ok = fetchAnswering('{"ok":true}');
  assert.equal(await sendRequest('https://example.test/exec', GOOD, { fetch: ok.send }), 'sent');
  const [call] = ok.calls;
  assert.equal(call.method, 'POST');
  // Anything but a simple content type would need a preflight, which Apps Script cannot answer.
  assert.deepEqual(call.headers, { 'Content-Type': 'text/plain;charset=utf-8' });
  assert.equal(call.credentials, 'omit');
  assert.deepEqual(JSON.parse(call.body), GOOD);

  const answers = { '{"ok":false,"code":"full"}': 'full', '{"ok":false,"code":"send"}': 'other', '<html>Sign in</html>': 'other' };
  for (const [body, result] of Object.entries(answers)) {
    assert.equal(await sendRequest('u', GOOD, { fetch: fetchAnswering(body).send }), result, body);
    assert.ok(result === 'sent' || FAILED[result]);
  }
  const offline = async () => { throw new TypeError('Failed to fetch'); };
  assert.equal(await sendRequest('u', GOOD, { fetch: offline }), 'other');
  const never = (url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  assert.equal(await sendRequest('u', GOOD, { fetch: never, timeoutMs: 5 }), 'other');
});

/**
 * Code.gs loaded with stand-ins for Google's mail, lock and storage.
 * @param {{stored?: object, locked?: boolean, mailFails?: boolean}} [options]
 */
function mailScript({ stored = {}, locked = false, mailFails = false } = {}) {
  const mail = [];
  const properties = { ...stored };
  let released = 0;
  const context = vm.createContext({
    console: { error() {} },
    MailApp: {
      sendEmail(message) {
        if (mailFails) throw new Error('quota');
        mail.push(message);
      },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => !locked, releaseLock: () => { released += 1; } }) },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => properties[key] ?? null,
        setProperties: (values) => Object.assign(properties, values),
      }),
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (text) => ({ setMimeType: () => text }) },
  });
  vm.runInContext(read('tools/beta-form/Code.gs'), context);
  const post = (body) => JSON.parse(context.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }));
  return { context, post, mail, properties, released: () => released };
}

test('the mail script emails support, with Reply-To the person asking', () => {
  const script = mailScript();
  assert.deepEqual(script.post({ ...GOOD, to: 'someone@example.com' }), { ok: true });
  assert.equal(script.mail.length, 1);
  const [message] = script.mail;
  assert.equal(message.to, 'support@getcornice.com', 'whatever the request says');
  assert.equal(message.replyTo, 'sam@example.com');
  assert.equal(message.subject, 'Beta request (Android): Sam Skier');
  for (const part of ['Android (Google Play)', 'Name: Sam Skier', 'Email: sam@example.com', 'Crew map']) assert.ok(message.body.includes(part), part);
  assert.equal(message.htmlBody, undefined);
  assert.equal(script.properties.sent, '1');
  assert.equal(script.released(), 1);
});

test('the page and the mail script agree on what a good request is', () => {
  const script = mailScript();
  for (const email of ['sam@example.com', 'sam', 'sam@example', 'a@example.com,b@example.com', `${'a'.repeat(250)}@example.com`]) {
    const values = { ...GOOD, email };
    assert.equal(script.post(values).ok, !checkRequest(values).errors.email, email);
  }
  for (const [field, limit] of Object.entries(LIMITS)) {
    if (field !== 'email') assert.equal(script.post({ ...GOOD, [field]: 'a'.repeat(limit + 1) }).ok, false, field);
  }
});

test('the mail script sends nothing for junk, a filled trap or a missing field', () => {
  const script = mailScript();
  for (const body of ['not json', 'null', { ...GOOD, beta: 'constructor' }, { ...GOOD, name: ' ' }, { ...GOOD, interest: undefined }, { ...GOOD, email: 5 }]) {
    assert.deepEqual(script.post(body), { ok: false, code: 'bad' });
  }
  // A bot is told it worked.
  assert.deepEqual(script.post({ ...GOOD, extra: 'http://spam.example' }), { ok: true });
  assert.equal(script.mail.length, 0);
});

test('line breaks cannot add to the email\'s headers', () => {
  const script = mailScript();
  script.post({ ...GOOD, name: 'Sam\r\nBcc: other@example.com' });
  assert.doesNotMatch(script.mail[0].subject, /[\r\n]/);
  assert.equal(script.post({ ...GOOD, email: 'sam@example.com\nBcc: other@example.com' }).ok, false);
});

test('the daily cap stops the mail, and a new day starts again', () => {
  const today = new Date().toISOString().slice(0, 10);
  const full = mailScript({ stored: { day: today, sent: '50' } });
  assert.deepEqual(full.post(GOOD), { ok: false, code: 'full' });
  assert.equal(full.mail.length, 0);
  assert.equal(full.released(), 1);
  const yesterday = mailScript({ stored: { day: '2000-01-01', sent: '50' } });
  assert.deepEqual(yesterday.post(GOOD), { ok: true });
  assert.equal(yesterday.properties.sent, '1');
});

test('a busy or failing mail service says so, and a failure is not counted', () => {
  assert.deepEqual(mailScript({ locked: true }).post(GOOD), { ok: false, code: 'busy' });
  const failing = mailScript({ mailFails: true });
  assert.deepEqual(failing.post(GOOD), { ok: false, code: 'send' });
  assert.equal(failing.properties.sent, undefined);
  assert.equal(failing.released(), 1);
});

test('opening the script in a browser answers and sends nothing', () => {
  const script = mailScript();
  assert.equal(JSON.parse(script.context.doGet()).ok, true);
  assert.equal(script.mail.length, 0);
});

/** An element with only what the pop-up script uses. */
function element(extra = {}) {
  const listeners = {};
  const attributes = {};
  return {
    hidden: false,
    textContent: '',
    focus() {},
    addEventListener: (type, listener) => { (listeners[type] ??= []).push(listener); },
    fire: (type) => Promise.all((listeners[type] ?? []).map((listener) => listener({ preventDefault() {}, target: element() }))),
    setAttribute: (name, value) => { attributes[name] = value; },
    getAttribute: (name) => attributes[name] ?? null,
    removeAttribute: (name) => { delete attributes[name]; },
    ...extra,
  };
}

/**
 * The page script wired to stand-in elements, with a filled-in form and a
 * send that waits for `answer()`.
 */
async function popUp() {
  const parts = new Map();
  const part = (selector) => parts.get(selector) ?? parts.set(selector, element()).get(selector);
  const link = element({ dataset: { beta: 'apple' } });
  const close = element();
  const dialog = element({
    open: false,
    showModal() { this.open = true; },
    close() { this.open = false; return this.fire('close'); },
    querySelectorAll: () => [close],
  });
  const done = element({ hidden: true });
  let resets = 0;
  const form = element({
    elements: { beta: { value: 'apple' }, name: element(), email: element(), interest: element() },
    querySelector: part,
    reset: () => { resets += 1; },
  });
  form.setAttribute('action', 'https://example.test/exec');
  const page = { '#beta-dialog': dialog, '#beta-form': form, '#beta-done': done };

  let answer;
  const real = { fetch: globalThis.fetch, FormData: globalThis.FormData };
  globalThis.document = { querySelector: (s) => page[s] ?? part(s), querySelectorAll: () => [link] };
  globalThis.FormData = class { [Symbol.iterator]() { return Object.entries(GOOD)[Symbol.iterator](); } };
  globalThis.fetch = () => new Promise((resolve) => { answer = () => resolve({ json: async () => ({ ok: true }) }); });
  // A fresh copy of the script, which wires itself to the stand-ins as it loads.
  await import(`../assets/js/beta-form.js?pop-up=${Math.random()}`);
  const restore = () => { Object.assign(globalThis, real); delete globalThis.document; };
  return { link, close, dialog, done, form, answer: () => answer(), resets: () => resets, restore };
}

test('a thank-you that arrives after the pop-up is closed is shown when it is opened again', async () => {
  const page = await popUp();
  try {
    await page.link.fire('click');
    const submitted = page.form.fire('submit');
    await page.dialog.close();
    page.answer();
    await submitted;

    await page.link.fire('click');
    assert.equal(page.done.hidden, false, 'the thank-you has not been seen yet');
    assert.equal(page.form.hidden, true);
    assert.equal(page.resets(), 0);

    // Once it has been seen and closed, the next opening is a fresh form.
    await page.close.fire('click');
    await page.link.fire('click');
    assert.equal(page.done.hidden, true);
    assert.equal(page.form.hidden, false);
    assert.equal(page.resets(), 1);
  } finally {
    page.restore();
  }
});
