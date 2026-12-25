/*
 * The beta request form on the landing page (#beta-dialog in index.html).
 *
 * The two beta buttons are mail links in the page. This turns each into a
 * button that opens the form, with that beta already picked. Nothing is
 * contacted until someone presses Send; then the request goes to the form's
 * action, the mail script in tools/beta-form, which emails it to
 * support@getcornice.com. Nothing is stored in the browser.
 *
 * Without this script, or while the form has no action, the mail links work
 * as mail links, so there is always a way to ask.
 */

/** The longest each field may be. The mail script holds requests to the same (tools/beta-form/Code.gs). */
export const LIMITS = { name: 80, email: 254, interest: 1000 };

/** How long to wait for the mail script. It can take several seconds to wake. */
const TIMEOUT_MS = 30_000;

/** What the form says when a request did not go through. The page adds the address to write to. */
export const FAILED = {
  full: 'We have had a lot of requests today, so the form is resting until tomorrow.',
  other: 'That did not go through. Please try again.',
};

/**
 * One address, with something on each side of the @ and a dot after it.
 * Spaces, commas and brackets are refused so it can only ever be one address
 * in the email's Reply-To. Whether it exists is found out by writing to it.
 */
const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/;

/**
 * Tidy what was typed and say what is wrong with it.
 * @param {{beta?: string, name?: string, email?: string, interest?: string, extra?: string}} values
 * @returns {{request: object, errors: Record<string, string>}} `errors` is by field name, empty when all is well
 */
export function checkRequest(values) {
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  const request = {
    beta: values.beta === 'android' ? 'android' : 'apple',
    name: text(values.name),
    email: text(values.email),
    interest: text(values.interest),
    extra: text(values.extra),
  };
  const errors = {};
  if (!request.name) errors.name = 'Enter your name.';
  else if (request.name.length > LIMITS.name) errors.name = `Keep your name under ${LIMITS.name} characters.`;
  if (!request.email) errors.email = 'Enter your email address.';
  else if (request.email.length > LIMITS.email || !EMAIL.test(request.email)) errors.email = 'Check your email address. It should look like name@example.com.';
  if (!request.interest) errors.interest = 'Tell us what interests you. A few words is fine.';
  else if (request.interest.length > LIMITS.interest) errors.interest = `Keep this under ${LIMITS.interest} characters.`;
  return { request, errors };
}

/**
 * Send a request to the mail script.
 *
 * The body is JSON labelled as plain text. A JSON label would make the
 * browser ask permission first (a preflight), which Apps Script cannot
 * answer. No cookies go with it.
 * @param {string} url
 * @param {object} request  from checkRequest
 * @param {{fetch?: Function, timeoutMs?: number}} [options]  for tests
 * @returns {Promise<'sent' | 'full' | 'other'>} never rejects
 */
export async function sendRequest(url, request, { fetch: send = globalThis.fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await send(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(request),
      credentials: 'omit',
      signal: controller.signal,
    });
    // Apps Script answers 200 even when it fails, so only its own "ok" counts.
    const answer = await response.json();
    if (answer.ok === true) return 'sent';
    return answer.code === 'full' ? 'full' : 'other';
  } catch {
    // Offline, too slow, or a Google error page instead of an answer.
    return 'other';
  } finally {
    clearTimeout(timer);
  }
}

/** Wire the buttons in the page to the form. */
function start() {
  const dialog = document.querySelector('#beta-dialog');
  const form = document.querySelector('#beta-form');
  const done = document.querySelector('#beta-done');
  // The attribute, not form.action, which gives the page's own address when it is empty.
  const url = form?.getAttribute('action');
  if (!url || !done || typeof dialog.showModal !== 'function') return;

  const failed = form.querySelector('#beta-failed');
  const submit = form.querySelector('button[type="submit"]');
  const submitLabel = submit.textContent;
  let sending = false;
  // The thank-you has been on screen and closed. A send can finish after the
  // pop-up is closed, so "sent" alone does not mean it was seen.
  let thanked = false;

  /** Show or clear the message under a field. */
  function mark(name, message = '') {
    const error = form.querySelector(`#beta-${name}-error`);
    error.textContent = message;
    error.hidden = !message;
    if (message) form.elements[name].setAttribute('aria-invalid', 'true');
    else form.elements[name].removeAttribute('aria-invalid');
  }

  /** Android testers are listed by Google account, so the email field says which address to give. */
  function showHint() {
    const hint = form.querySelector('#beta-email-hint');
    hint.hidden = form.elements.beta.value !== 'android';
    // A field reads out what it names as its description even when that is
    // hidden, so the email field names the hint only while the hint shows.
    form.elements.email.setAttribute('aria-describedby', hint.hidden ? 'beta-email-error' : 'beta-email-hint beta-email-error');
  }

  function open(beta) {
    // A thank-you already seen makes way for a new request. A form half
    // written, or still on its way, is left as it was.
    if (thanked) {
      form.reset();
      done.hidden = true;
      form.hidden = false;
      thanked = false;
    }
    if (!sending) form.elements.beta.value = beta;
    showHint();
    dialog.showModal();
    if (form.hidden) done.focus();
    else form.elements.name.focus();
  }

  for (const link of document.querySelectorAll('a[data-beta]')) {
    // It no longer goes anywhere, so it is announced, and pressed, as a button.
    link.setAttribute('role', 'button');
    link.setAttribute('aria-haspopup', 'dialog');
    link.addEventListener('click', (event) => {
      event.preventDefault();
      open(link.dataset.beta);
    });
    link.addEventListener('keydown', (event) => {
      if (event.key !== ' ') return;
      event.preventDefault();
      open(link.dataset.beta);
    });
  }
  for (const button of dialog.querySelectorAll('[data-beta-close]')) {
    button.addEventListener('click', () => dialog.close());
  }
  // However it is closed (a button or Escape).
  dialog.addEventListener('close', () => {
    if (!done.hidden) thanked = true;
  });
  form.addEventListener('change', showHint);
  // A message goes as soon as its field is being put right.
  form.addEventListener('input', (event) => {
    if (event.target.getAttribute('aria-invalid')) mark(event.target.name);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    const { request, errors } = checkRequest(Object.fromEntries(new FormData(form)));
    for (const name of ['name', 'email', 'interest']) mark(name, errors[name]);
    failed.hidden = true;
    const [first] = Object.keys(errors);
    if (first) {
      form.elements[first].focus();
      return;
    }
    // aria-disabled, not disabled, so the button keeps the keyboard's place.
    sending = true;
    submit.setAttribute('aria-disabled', 'true');
    submit.textContent = 'Sending';
    const result = await sendRequest(url, request);
    sending = false;
    submit.removeAttribute('aria-disabled');
    submit.textContent = submitLabel;
    if (result === 'sent') {
      document.querySelector('#beta-done-email').textContent = request.email;
      form.hidden = true;
      done.hidden = false;
      if (dialog.open) done.focus();
    } else {
      failed.querySelector('span').textContent = FAILED[result];
      failed.hidden = false;
    }
  });
}

// Imported by the tests in Node, where there is no page.
if (typeof document !== 'undefined') start();
