/*
 * The mail script behind the beta request form on getcornice.com. It is a
 * Google Apps Script web app: the page posts a request here, and it is
 * emailed to support@getcornice.com with Reply-To set to the person asking,
 * so answering them is just pressing Reply. README.md beside this file says
 * how to publish it.
 *
 * Anyone on the internet can post to it, so it takes nothing from the
 * request about where the email goes: the address below is the only one it
 * ever writes to. There are no passwords or keys here or in the page.
 */

const TO = 'support@getcornice.com';

/** Emails in a day (UTC). Past this the form asks people to write instead. */
const DAILY_CAP = 50;

/** The longest each field may be, as the page holds them (assets/js/beta-form.js). */
const LIMITS = { name: 80, email: 254, interest: 1000 };

/** One plain address. The same rule as the page's. */
const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/;

const BETAS = { apple: 'iPhone, iPad and Mac (TestFlight)', android: 'Android (Google Play)' };

/** The page's request. Apps Script calls this for every POST. */
function doPost(e) {
  return reply(handle(e));
}

/** Opening the address in a browser shows the script is published. It sends nothing. */
function doGet() {
  return reply({ ok: true, service: 'Cornice beta form' });
}

/** An answer as JSON. Apps Script cannot set a status code, so `ok` says how it went. */
function reply(answer) {
  return ContentService.createTextOutput(JSON.stringify(answer)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Check a request and email it.
 * @returns {{ok: boolean, code?: 'bad' | 'full' | 'busy' | 'send'}}
 */
function handle(e) {
  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return { ok: false, code: 'bad' };
  }
  if (!data || typeof data !== 'object') return { ok: false, code: 'bad' };
  // The trap: people never see this field, so a bot filled it in. It gets
  // the answer a real request gets, and nothing is sent.
  if (data.extra) return { ok: true };

  const request = clean(data);
  if (!request) return { ok: false, code: 'bad' };

  // One request at a time, so the day's count cannot be overrun.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, code: 'busy' };
  try {
    const store = PropertiesService.getScriptProperties();
    const today = new Date().toISOString().slice(0, 10);
    const sent = store.getProperty('day') === today ? Number(store.getProperty('sent')) : 0;
    if (sent >= DAILY_CAP) return { ok: false, code: 'full' };
    MailApp.sendEmail(message(request));
    store.setProperties({ day: today, sent: String(sent + 1) });
    return { ok: true };
  } catch (err) {
    // For the script's own log (Executions, in the script editor).
    console.error('The request was not emailed: ' + err.message);
    return { ok: false, code: 'send' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * The request's fields, tidied, or null if one is missing, too long or (for
 * the email) not an address. Name and email go into the email's headers, so
 * line breaks and other control characters are taken out of them.
 */
function clean(data) {
  const line = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '');
  const name = line(data.name);
  const email = line(data.email);
  const interest = typeof data.interest === 'string' ? data.interest.trim() : '';
  if (!Object.prototype.hasOwnProperty.call(BETAS, data.beta)) return null;
  if (!name || name.length > LIMITS.name) return null;
  if (email.length > LIMITS.email || !EMAIL.test(email)) return null;
  if (!interest || interest.length > LIMITS.interest) return null;
  return { beta: data.beta, name, email, interest };
}

/** The email for a request: plain text, so nothing typed is read as markup. */
function message(request) {
  return {
    to: TO,
    replyTo: request.email,
    name: 'getcornice.com beta form',
    subject: 'Beta request (' + (request.beta === 'android' ? 'Android' : 'Apple') + '): ' + request.name,
    body: [
      'Beta: ' + BETAS[request.beta],
      'Name: ' + request.name,
      'Email: ' + request.email,
      '',
      'What interests them:',
      request.interest,
      '',
      'Reply to this email to answer them.',
    ].join('\n'),
  };
}
