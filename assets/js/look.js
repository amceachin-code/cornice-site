/*
 * The 360 photos on the landing page (section #look in index.html).
 *
 * One of the two scripts on getcornice.com (the other is beta-form.js), and
 * tests/site.test.mjs keeps it to those two. It sends nothing, stores nothing, and loads only the pictures in
 * assets/img/look. Without it (or without WebGL) the section shows a still of
 * the same view, so nothing here is needed to read the page.
 *
 * A 360 photo is one picture twice as wide as it is tall, with longitude
 * across and latitude down. Rather than wrap it around a sphere, as the app
 * does with three.js (mammoth-3d/web/src/pano.js), a small shader works out
 * for each screen pixel which way it looks and reads that spot in the photo.
 * That needs no library. Turning follows the app's rules so both feel alike.
 */

/**
 * How much of the view shows, in degrees. The stills were rendered at
 * exactly this size (100 across, 59.15 down), so swapping a still for the
 * live view does not make the picture jump.
 */
export const VIEW = { across: 100, down: 59.15 };

/** Looking straight up or down would flip the view over, so stop short. */
const TILT_LIMIT = 85;
const KEY_TURN = 10; // degrees per arrow key press
const SWING = { degrees: 25, ms: 3600 };

/*
 * Telling a turn from a scroll. Safari on iPhone starts a scroll once a finger
 * has moved about 10 px, and then cancels the drag, so this has to decide
 * sooner. Thumbs swing in an arc, so a turn often sets off at a slant: it
 * counts as sideways unless it is clearly more up or down.
 */
const TOUCH_SLOP = 4; // pixels a finger moves sideways before it turns the view
const SLANT = 0.6; // how far sideways, for each pixel up or down, is still a turn

/*
 * After a flick the view coasts, then settles. A phone shows about 55 degrees
 * at once, so without this, turning all the way round takes eight full swipes.
 */
const COAST = { settleMs: 500, stopMs: 2500, fastest: 0.4 }; // fastest: degrees per ms
const FLICK_MS = 100; // the speed of a flick is measured over its last moments

const rad = (degrees) => (degrees * Math.PI) / 180;

/** A new direction, with the tilt held short of straight up and down. */
export function turn({ yaw, pitch }, byYaw, byPitch) {
  return {
    yaw: (yaw + byYaw) % 360,
    pitch: Math.min(TILT_LIMIT, Math.max(-TILT_LIMIT, pitch + byPitch)),
  };
}

/**
 * Half the view's width and height, as tangents, for a box of this shape.
 * It crops the way CSS "object-fit: cover" crops the still: a box wider than
 * the still loses top and bottom, a narrower one loses the sides. That also
 * keeps very wide windows from stretching the edges of the picture.
 */
export function halfView(width, height) {
  const across = Math.tan(rad(VIEW.across / 2));
  const down = Math.tan(rad(VIEW.down / 2));
  const shape = width / height;
  return shape > across / down
    ? { x: across, y: across / shape }
    : { x: down * shape, y: down };
}

/**
 * The direction after a drag of (dx, dy) pixels: the picture follows the
 * hand, so dragging left looks right.
 * @param {number} height  the view's height in pixels
 * @param {number} halfY   halfView().y
 */
export function dragLook(look, dx, dy, height, halfY) {
  const degreesPerPixel = (2 * Math.atan(halfY) * 180) / Math.PI / Math.max(1, height);
  return turn(look, -dx * degreesPerPixel, dy * degreesPerPixel);
}

/** Whether a finger that has moved (dx, dy) pixels is turning the view. */
export function isTurning(dx, dy) {
  return Math.abs(dx) >= TOUCH_SLOP && Math.abs(dx) >= Math.abs(dy) * SLANT;
}

/**
 * How fast the finger was going when it let go, in pixels per ms.
 * @param {{x: number, at: number}[]} trail  where it was lately, oldest first
 * @param {number} now  when it let go; a finger that stopped first has no speed
 */
export function flickSpeed(trail, now) {
  const recent = trail.filter(({ at }) => now - at <= FLICK_MS);
  if (recent.length < 2) return 0;
  return (recent.at(-1).x - recent[0].x) / Math.max(1, now - recent[0].at);
}

/** How many degrees a coast has turned after `ms`, given its starting speed
 * in degrees per ms. It slows smoothly toward a stop. */
export function coastAt(speed, ms) {
  const capped = Math.min(COAST.fastest, Math.max(-COAST.fastest, speed));
  return capped * COAST.settleMs * (1 - Math.exp(-ms / COAST.settleMs));
}

/** How far the opening swing has turned at time t (0 to 1): out and back. */
export function swingAt(t) {
  const eased = t * t * (3 - 2 * t); // starts and stops gently
  return SWING.degrees * Math.sin(Math.PI * eased);
}

/**
 * The sign board for a spot (its data-spot), or undefined when no board has
 * that name. A round photo on the map names its spot the same way
 * (data-look), and this is how its link finds the board to press for it.
 */
export function boardFor(signs, spot) {
  return signs.find((sign) => sign.dataset.spot === spot);
}

const VERTEX = `
attribute vec2 corner;
varying vec2 at;
void main() { at = corner; gl_Position = vec4(corner, 0.0, 1.0); }`;

const FRAGMENT = `
precision highp float;
varying vec2 at;
uniform vec2 halfView;
uniform vec2 look; // yaw, pitch in radians
uniform sampler2D photo;
void main() {
  vec3 d = normalize(vec3(at * halfView, 1.0));
  float c = cos(look.y), s = sin(look.y);
  d = vec3(d.x, d.y * c + d.z * s, d.z * c - d.y * s);
  float across = atan(d.x, d.z) + look.x;
  float down = asin(clamp(d.y, -1.0, 1.0));
  gl_FragColor = texture2D(photo, vec2(across / 6.28318530718 + 0.5, 0.5 - down / 3.14159265359));
}`;

/**
 * Draws one 360 photo on a canvas.
 * @returns {{show: (photo: HTMLImageElement) => void,
 *   draw: (look: {yaw: number, pitch: number}) => void}|null}
 *   null when this browser cannot draw it
 */
function createPainter(canvas) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false });
  // The photos are 4096 px wide; a few old phones cannot hold that.
  if (!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 4096) return null;
  const program = gl.createProgram();
  for (const [kind, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  // One triangle big enough to cover the whole canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); // all the way round
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // No smaller copies (mipmaps): they would draw a seam where the photo's
  // left and right edges meet.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const halfAt = gl.getUniformLocation(program, 'halfView');
  const lookAt = gl.getUniformLocation(program, 'look');

  return {
    show(photo) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, photo);
    },
    draw({ yaw, pitch }) {
      const { clientWidth, clientHeight } = canvas;
      if (!clientWidth || !clientHeight) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.round(clientWidth * ratio);
      const height = Math.round(clientHeight * ratio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      const half = halfView(width, height);
      gl.uniform2f(halfAt, half.x, half.y);
      gl.uniform2f(lookAt, rad(yaw), rad(pitch));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

/** Fetch and decode a picture. */
async function loadPicture(src) {
  const picture = new Image();
  picture.src = src;
  await picture.decode();
  return picture;
}

/** Bring the section to life. Each sign's data-* attributes describe its spot. */
function start(section) {
  const view = section.querySelector('.look__view');
  const still = view.querySelector('img');
  const hint = section.querySelector('.look__hint');
  const caption = section.querySelector('.look__caption');
  const signs = [...section.querySelectorAll('.look__sign')];
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  const canvas = document.createElement('canvas');
  let painter = createPainter(canvas); // null: the signs change the still instead
  let look = { yaw: 0, pitch: 0 };
  let live = false; // a 360 is on screen
  let moved = false; // someone has turned the view, so the hint is done
  let onScreen = false; // at least half of the view can be seen
  let swung = false; // the opening swing has had its turn
  let motion = 0; // the swing's or a coast's animation frame, 0 when still
  let request = 0; // counts choices, so a slow picture cannot replace a later one

  const draw = () => { if (live) painter.draw(look); };
  const stopMotion = () => { cancelAnimationFrame(motion); motion = 0; };
  /** Turn by itself for a while: turnedAt(ms) is how far it has gone by then. */
  const animate = (length, turnedAt) => {
    stopMotion();
    const from = look;
    let began;
    const step = (now) => {
      began ??= now;
      const ms = Math.min(length, now - began);
      look = turn(from, turnedAt(ms), 0);
      draw();
      motion = ms < length ? requestAnimationFrame(step) : 0;
    };
    motion = requestAnimationFrame(step);
  };
  const say = (words) => { hint.textContent = words; hint.hidden = !words; };

  /**
   * Turn out and back, once, to show that the picture moves. Asked for both
   * when a photo arrives and when the view scrolls into sight, because it
   * needs both: the photo loads early, and a swing nobody sees is wasted.
   */
  const swingOnce = () => {
    if (swung || moved || !live || !onScreen || calm.matches) return;
    swung = true;
    animate(SWING.ms, (ms) => swingAt(ms / SWING.ms));
  };

  /** Show a spot's still: no WebGL, or its 360 did not load. The view stops
   * offering to turn (the styles read tabindex too). */
  const showStill = (sign) => {
    stopMotion();
    live = false;
    canvas.hidden = true;
    for (const name of ['tabindex', 'role', 'aria-label']) view.removeAttribute(name);
    still.removeAttribute('aria-hidden');
    still.src = `assets/img/look/${sign.dataset.spot}.jpg`;
    still.alt = sign.dataset.alt;
    say('');
  };

  const choose = async (sign) => {
    const mine = ++request;
    for (const other of signs) other.setAttribute('aria-pressed', String(other === sign));
    if (!painter) { showStill(sign); return; }
    say(`Loading ${sign.dataset.name}`);
    let photo;
    try {
      photo = await loadPicture(`assets/img/look/${sign.dataset.spot}-360.jpg`);
    } catch {
      if (mine === request) showStill(sign);
      return;
    }
    if (mine !== request || !painter) return;
    stopMotion();
    painter.show(photo);
    look = { yaw: Number(sign.dataset.yaw), pitch: Number(sign.dataset.pitch) };
    live = true;
    canvas.hidden = false;
    // The still stays under the canvas with the description of the photo
    // the page opened on. The view's own label describes the photo that is
    // showing, so the still is kept from being read out beside it.
    still.setAttribute('aria-hidden', 'true');
    view.tabIndex = 0;
    // "application" so screen readers pass the arrow keys through, as in the app.
    view.setAttribute('role', 'application');
    view.setAttribute('aria-label', `360 photo. ${sign.dataset.alt}. Use the arrow keys to look around.`);
    draw();
    say(moved ? '' : 'Drag to look around');
    swingOnce();
  };

  /** Someone took over: end any motion and drop the hint. */
  const takeOver = () => {
    stopMotion();
    if (!moved) { moved = true; say(''); }
  };

  // The dragging pointer: where it last was, whether it is turning the view
  // yet, and (for a finger) its trail, which gives a flick its speed.
  let hand = null;
  /** The direction after dragging this view by (dx, dy) pixels. */
  const dragged = (from, dx, dy) => {
    const { clientWidth, clientHeight } = view;
    return dragLook(from, dx, dy, clientHeight, halfView(clientWidth, clientHeight).y);
  };
  /** Start turning if the finger, now at (x, y), has set off sideways. */
  const decide = (x, y) => {
    if (hand.turning || !isTurning(x - hand.x, y - hand.y)) return;
    hand.turning = true;
    hand.x = x; // start from here, so the picture does not jump
    hand.y = y;
  };
  view.addEventListener('pointerdown', (ev) => {
    if (!live || hand || ev.button !== 0) return;
    if (moved) stopMotion(); // a touch catches a coasting view
    // A finger may only be scrolling the page, so it turns nothing (and the
    // opening swing carries on) until it has clearly moved sideways.
    const touch = ev.pointerType === 'touch';
    hand = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, touch, turning: !touch, trail: [] };
    view.setPointerCapture(ev.pointerId);
  });
  // Once a finger is turning the view, the page must not scroll under it:
  // Safari would cancel the drag, and the view would stop partway. Only a
  // touch event can say so, and only if it is not passive.
  view.addEventListener('touchmove', (ev) => {
    if (!live || !hand?.touch || ev.touches.length !== 1) return; // two fingers pinch the page
    decide(ev.touches[0].clientX, ev.touches[0].clientY);
    if (hand.turning && ev.cancelable) ev.preventDefault();
  }, { passive: false });
  view.addEventListener('pointermove', (ev) => {
    if (!live || hand?.id !== ev.pointerId) return;
    decide(ev.clientX, ev.clientY);
    if (!hand.turning) return;
    const dx = ev.clientX - hand.x;
    // A finger that has got this far set off sideways, so it has the view
    // and may tilt it too. One that sets off up or down never gets here: it
    // scrolls the page (touch-action: pan-y in the styles).
    const dy = ev.clientY - hand.y;
    hand.x = ev.clientX;
    hand.y = ev.clientY;
    if (hand.touch) {
      hand.trail = hand.trail.filter(({ at }) => ev.timeStamp - at <= FLICK_MS);
      hand.trail.push({ x: ev.clientX, at: ev.timeStamp });
    }
    if (!dx && !dy) return;
    takeOver();
    look = dragged(look, dx, dy);
    draw();
  });
  view.addEventListener('pointerup', (ev) => {
    if (hand?.id !== ev.pointerId) return;
    const speed = flickSpeed(hand.trail, ev.timeStamp);
    hand = null;
    if (!live || !speed || calm.matches) return;
    const { yaw: degreesPerMs } = dragged({ yaw: 0, pitch: 0 }, speed, 0);
    animate(COAST.stopMs, (ms) => coastAt(degreesPerMs, ms));
  });
  view.addEventListener('pointercancel', (ev) => { if (hand?.id === ev.pointerId) hand = null; });

  view.addEventListener('keydown', (ev) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[ev.key];
    if (!live || !by || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    ev.preventDefault();
    takeOver();
    look = turn(look, by[0] * KEY_TURN, by[1] * KEY_TURN);
    draw();
  });

  /** Show a spot's photo and say which it is under the view. */
  const pick = (sign) => {
    caption.textContent = sign.dataset.caption;
    choose(sign);
  };
  for (const sign of signs) sign.addEventListener('click', () => pick(sign));
  // A round photo on the map of the mountain (a[data-look], in the part of
  // the page above this one) opens its own spot, as pressing that spot's
  // board would. The link's own address still brings this section into
  // view; here only the photo is chosen. This sits before the check for
  // WebGL below, so without it the link still changes the still. A link
  // naming a spot with no board stays a plain link to the section.
  for (const link of document.querySelectorAll('a[data-look]')) {
    const sign = boardFor(signs, link.dataset.look);
    if (sign) link.addEventListener('click', () => pick(sign));
  }
  section.querySelector('.look__signs').hidden = false;
  if (!painter) return;

  canvas.hidden = true;
  // The browser took WebGL away (it may, to save memory): stills from here on.
  canvas.addEventListener('webglcontextlost', () => {
    painter = null;
    canvas.remove();
    showStill(signs.find((sign) => sign.getAttribute('aria-pressed') === 'true'));
  });
  still.after(canvas);
  new ResizeObserver(draw).observe(view);

  // The first 360 is about 1 MB, so wait until the section is nearly on
  // screen. A sign pressed before then has already started its own.
  const near = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    near.disconnect();
    if (request === 0) choose(signs[0]);
  }, { rootMargin: '200px' });
  near.observe(view);
  new IntersectionObserver((entries) => {
    // The ratio, not isIntersecting: browsers differ on whether that waits
    // for the threshold.
    onScreen = entries.at(-1).intersectionRatio >= 0.5;
    swingOnce();
  }, { threshold: 0.5 }).observe(view);
}

// The tests import this file in Node for its math, where there is no page.
if (typeof document !== 'undefined') {
  const section = document.querySelector('#look');
  if (section) start(section);
}
