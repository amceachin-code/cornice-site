"""Blur the faces of bystanders in the 360 photos on the page, and in their stills.

A 360 photo shows everyone who stood around the camera, and a visitor can turn
the view to look at any of them. The people in these photos did not ask to be
on a landing page, so every head with a face in view is blurred before a photo
is published. Heads seen from behind and specks too far off to make out are
left alone, as is the helmet of the person carrying the camera.

Each spot has two pictures in assets/img/look: <spot>-360.jpg, the whole
sphere, and <spot>.jpg, the still that shows before the 360 loads. Both are
blurred, in the same places:

- FACES lists the heads by hand, as ovals on the whole-sphere picture. There
  is no face detector here on purpose: a detector misses faces behind goggles
  and hoods, and a missed face is the one mistake this file exists to prevent.
  Someone looks over the whole frame and writes the ovals down.
- For the still, each oval is sent through the same ffmpeg projection that
  made the still (the direction comes from the spot's data-yaw and data-pitch
  in index.html), so the blur lands on the same head. The still itself is not
  remade from the 360, because the 360 on the page is smaller than the frame
  the still was first cut from, and a remade still would be softer all over.

Run it on photos that have not been blurred (needs Pillow and ffmpeg):

    python3 tools/look/blur_faces.py

It rewrites the pictures in place with the JPEG settings they already have.
A spot whose listed heads are all blurred already, in the 360 and in the
still, is left alone, so running it again saves nothing. Every spot it is
about to change is checked first, and if one cannot be done safely it stops
before any picture is written. To add a spot: add its two pictures (the
README says how), look over the whole frame, add its ovals to FACES, and run
this.

    python3 tools/look/blur_faces.py --check

reports whether every listed head is blurred in the pictures as they stand,
the 360s and the stills, and changes nothing. test_blur_faces.py runs the
same check.
"""
import os
import re
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageStat, JpegImagePlugin

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.dirname(os.path.dirname(HERE))
LOOK = os.path.join(SITE, 'assets', 'img', 'look')
PAGE = os.path.join(SITE, 'index.html')

# How much of the view a still shows, in degrees, and its size in pixels.
# assets/js/look.js draws the 360 at the same size (VIEW there), so the two
# must agree or the still and the 360 would not line up.
STILL = {'across': 100, 'down': 59.15, 'width': 1680, 'height': 800}

# Every head with a face in view, as (centre x, centre y, half width, half
# height) in pixels of the 4096 by 2048 whole-sphere picture. Looked over by
# hand on December 24, 2026, band by band, then each oval checked on a
# close-up. A spot with nobody facing the camera has an empty list, which says
# it was looked at.
FACES = {
    'summit': [
        (410, 1049, 9, 10), (451, 1046, 9, 10),        # two skiers by the building
        (920, 1048, 10, 11), (935, 1045, 10, 11),      # two people standing at the edge
        (1040, 1081, 17, 19), (1078, 1081, 16, 17),    # the pair nearest the rope line
        (1056, 1045, 11, 12),                          # and the person behind them
        (1540, 1114, 32, 32),                          # the skier nearest the camera
        (1621, 1149, 14, 13),                          # the one bending to a binding
        (1738, 1070, 26, 16),                          # three people beside the trail sign
    ],
    'cornice-bowl': [
        (581, 983, 17, 19),                            # by the boundary signs
        (716, 996, 26, 32),                            # the skier beside them, and one behind
        (1161, 1070, 15, 16),
        (1301, 1088, 13, 14), (1396, 1084, 11, 12), (1404, 1105, 10, 10),  # three on the slope
        (1965, 1236, 28, 27),                          # the skier nearest the camera
        (2249, 1298, 11, 12),                          # the skier below
    ],
    'avi-2': [],
}

# A blur this many times the oval's larger half-size turns a head into a smear
# with no features left. Under about a third, goggles and a jaw line survive.
STRENGTH = 0.6
SMALLEST_BLUR = 4  # px: below this a tiny head is barely changed
FEATHER = 0.25     # the oval's edge fades over this share of its size, so no hard rim shows


def oval_mask(size, face, scale=1.0):
    """A grey picture of the given size: white inside the oval, black outside.

    face is (cx, cy, rx, ry). scale stretches the oval about its own centre,
    which the check uses to look only at the middle of a head."""
    cx, cy, rx, ry = face
    mask = Image.new('L', size, 0)
    ImageDraw.Draw(mask).ellipse((cx - rx * scale, cy - ry * scale, cx + rx * scale, cy + ry * scale), fill=255)
    return mask


def blur_under(picture, mask):
    """Blur picture where mask is white, in place, and say whether anything was covered.

    The blur's strength follows the size of the white patch, so a small far
    head and a large near one both lose their features without the large one
    turning into a blot across half the frame. Only the patch and a margin
    round it are touched: everything else keeps the bytes it had, so saving
    the picture with its own JPEG settings changes nothing outside the blur."""
    box = mask.getbbox()
    if box is None:
        return False
    half = max(box[2] - box[0], box[3] - box[1]) / 2
    radius = max(SMALLEST_BLUR, half * STRENGTH)
    feather = max(1.5, half * FEATHER)
    # The margin gives the blur real picture to draw on at the patch's edge.
    grow = int(radius * 3 + feather * 3)
    area = (max(0, box[0] - grow), max(0, box[1] - grow), min(picture.width, box[2] + grow), min(picture.height, box[3] + grow))
    patch = picture.crop(area)
    soft = mask.crop(area).filter(ImageFilter.GaussianBlur(feather))
    # Feathering alone would let the head's centre show through at part
    # strength, so the mask is pushed back up to full white in the middle.
    soft = soft.point(lambda v: min(255, v * 2))
    picture.paste(patch.filter(ImageFilter.GaussianBlur(radius)), area[:2], soft)
    return True


def directions(page=PAGE):
    """Which way each spot's still looks: {spot: (yaw, pitch)}, read from the page.

    The page's sign buttons are the one place these are written (look.js
    starts the 360 from them too), so reading them here keeps the still's
    blur in step if a still is ever recut."""
    with open(page, encoding='utf-8') as file:
        html = file.read()
    found = {}
    for button in re.findall(r'<button class="look__sign"[^>]*>', html):
        spot = re.search(r'data-spot="([^"]+)"', button)
        yaw = re.search(r'data-yaw="(-?[\d.]+)"', button)
        pitch = re.search(r'data-pitch="(-?[\d.]+)"', button)
        if spot and yaw and pitch:
            found[spot.group(1)] = (float(yaw.group(1)), float(pitch.group(1)))
    return found


def to_still(source, out, yaw, pitch):
    """Cut the still's view out of a whole-sphere picture, with ffmpeg, as the README's command does."""
    view = (f"v360=e:rectilinear:h_fov={STILL['across']}:v_fov={STILL['down']}:yaw={yaw}:pitch={pitch}"
            f":w={STILL['width']}:h={STILL['height']}:interp=lanczos")
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', source, '-vf', view, '-frames:v', '1', out], check=True, timeout=120)


def framing_gap(sphere_path, still_path, yaw, pitch, work):
    """How far the still is from the same view cut out of the 360, as a mean grey difference (0 to 255).

    A small number means the projection used here is the one that made the
    still, so an oval sent through it lands on the right head. A large one
    means the still was cut some other way, and blurring it by this route
    would blur the wrong place."""
    cut = os.path.join(work, 'cut.png')
    to_still(sphere_path, cut, yaw, pitch)
    small = (STILL['width'] // 8, STILL['height'] // 8)
    a = Image.open(cut).convert('L').resize(small, Image.LANCZOS)
    b = Image.open(still_path).convert('L').resize(small, Image.LANCZOS)
    return ImageStat.Stat(ImageChops.difference(a, b)).mean[0]


def still_masks(size, faces, yaw, pitch, work, scale=1.0):
    """Each oval as it falls on the still: (face, grey mask) for every head that is in the still's view.

    size is the whole-sphere picture's, which the ovals are measured on.
    scale shrinks each oval about its centre, as in oval_mask."""
    masks = []
    for n, face in enumerate(faces):
        whole = os.path.join(work, f'oval-{n}.png')
        seen = os.path.join(work, f'oval-{n}-still.png')
        oval_mask(size, face, scale).save(whole)
        to_still(whole, seen, yaw, pitch)
        mask = Image.open(seen).convert('L').point(lambda v: 255 if v > 96 else 0)
        if mask.getbbox():
            masks.append((face, mask))
    return masks


def detail(picture, mask):
    """How much fine detail the picture has where mask is white: the spread of its edges, 0 for a flat patch.

    A face has eyes, a mouth and a jaw line, all edges; a blurred one has
    none. This is what tells a blurred head from a sharp one without knowing
    what a face is."""
    edges = picture.convert('L').filter(ImageFilter.FIND_EDGES)
    return ImageStat.Stat(edges, mask).mean[0]


# Measured on these photos: the listed heads read from 16 to 58 before the
# blur and from 1.3 to 3.4 after it, and in the stills from 24 to 51 before
# and from 1.3 to 2.5 after. The line between is set clear of both.
BLURRED_BELOW = 7


def unblurred(look=LOOK, faces=FACES):
    """The heads that are still sharp in the whole-sphere pictures: a list of (spot, face, detail)."""
    left = []
    for spot, ovals in faces.items():
        sphere = Image.open(os.path.join(look, f'{spot}-360.jpg')).convert('RGB')
        for face in ovals:
            # The middle of the oval only: its rim is meant to fade into the sharp picture.
            amount = detail(sphere, oval_mask(sphere.size, face, scale=0.6))
            if amount >= BLURRED_BELOW:
                left.append((spot, face, round(amount, 1)))
    return left


def unblurred_stills(look=LOOK, faces=FACES, page=PAGE):
    """The heads that are still sharp in the stills: a list of (spot, face, detail). Needs ffmpeg.

    Each oval is sent through the still's projection, as when it was
    blurred, and the middle of it is read on the still."""
    left = []
    where = directions(page)
    for spot, ovals in faces.items():
        if not ovals or spot not in where:
            continue
        with Image.open(os.path.join(look, f'{spot}-360.jpg')) as sphere:
            size = sphere.size
        still = Image.open(os.path.join(look, f'{spot}.jpg')).convert('RGB')
        with tempfile.TemporaryDirectory() as work:
            for face, mask in still_masks(size, ovals, *where[spot], work, scale=0.6):
                amount = detail(still, mask)
                if amount >= BLURRED_BELOW:
                    left.append((spot, face, round(amount, 1)))
    return left


def save_as_it_was(picture, path):
    """Save a JPEG over itself with the tables and sampling it was opened with.

    Blocks the blur did not touch then come out as they went in, where a
    fresh encode at a guessed quality would soften the whole photo a little
    each time it was saved.

    ffmpeg writes these photos with full color detail, but declares it in a
    form Pillow has no name for, and Pillow's "keep" then falls back to
    halving the color detail across the whole picture (measured: a third of
    all pixels changed). So where Pillow cannot name the sampling, full color
    detail is asked for outright, which is what the file holds."""
    sampling = JpegImagePlugin.get_sampling(picture)
    # Not quality='keep': that setting also forces the sampling back to "keep".
    picture.save(path, 'JPEG', qtables=picture.quantization, subsampling=sampling if sampling >= 0 else 0)


# The widest framing gap at which a still counts as cut the way this file
# cuts it. Measured on these photos: 2 to 4 for a still and its own 360.
WIDEST_GAP = 12


def check_framing(spot, yaw, pitch, look=LOOK):
    """Stop if a spot's still was not cut from its 360 the way this file cuts one. Writes nothing."""
    with tempfile.TemporaryDirectory() as work:
        gap = framing_gap(os.path.join(look, f'{spot}-360.jpg'), os.path.join(look, f'{spot}.jpg'), yaw, pitch, work)
    if gap > WIDEST_GAP:
        raise SystemExit(f'{spot}: the still does not match the 360 cut at yaw {yaw}, pitch {pitch} (gap {gap:.1f}); no picture was changed')


def blur_spot(spot, faces, yaw, pitch, look=LOOK):
    """Blur one spot's whole-sphere picture and its still. Returns how many heads fell in the still.

    Call check_framing for the spot first: this trusts that the still is
    the 360's own view."""
    sphere_path = os.path.join(look, f'{spot}-360.jpg')
    still_path = os.path.join(look, f'{spot}.jpg')
    with tempfile.TemporaryDirectory() as work:
        sphere = Image.open(sphere_path)
        sphere.load()
        masks = still_masks(sphere.size, faces, yaw, pitch, work)
        for face in faces:
            blur_under(sphere, oval_mask(sphere.size, face))
        save_as_it_was(sphere, sphere_path)
        still = Image.open(still_path)
        still.load()
        for _, mask in masks:
            blur_under(still, mask)
        save_as_it_was(still, still_path)
    return len(masks)


def main(argv, faces=FACES, look=LOOK, page=PAGE):
    """Blur every spot that needs it, or with --check only report. Returns the exit code.

    faces, look and page are the list of heads, the folder of pictures and
    the page that gives each still its direction; the tests pass their own."""
    # Each sharp head, with its spot and the picture it is sharp in.
    sharp = [(spot, f'{spot}-360.jpg', face, amount) for spot, face, amount in unblurred(look, faces)]
    sharp += [(spot, f'{spot}.jpg', face, amount) for spot, face, amount in unblurred_stills(look, faces, page)]
    if '--check' in argv:
        for _, name, face, amount in sharp:
            print(f'{name}: the head at {face[:2]} is still sharp (detail {amount})')
        print('every listed head is blurred' if not sharp else f'{len(sharp)} sharp')
        return 1 if sharp else 0
    where = directions(page)
    needs = {spot for spot, *_ in sharp}
    todo = []
    for spot, ovals in faces.items():
        if spot not in where:
            raise SystemExit(f'{spot} has no sign button with data-yaw and data-pitch in index.html; no picture was changed')
        if not ovals:
            print(f'{spot}: nobody facing the camera, left as it is')
        elif spot not in needs:
            print(f'{spot}: every listed head is blurred already, left as it is')
        else:
            todo.append(spot)
    # Every spot is checked before any is written, so a refusal leaves all
    # the pictures as they were.
    for spot in todo:
        check_framing(spot, *where[spot], look=look)
    for spot in todo:
        shown = blur_spot(spot, faces[spot], *where[spot], look=look)
        print(f'{spot}: {len(faces[spot])} heads blurred in the 360, {shown} of them in the still')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
