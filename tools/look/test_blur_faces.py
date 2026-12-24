"""Tests for blur_faces.py. Run: python3 -m unittest test_blur_faces (from
tools/look, with Pillow and ffmpeg installed). ThePagesPhotosTest reads the
photos the page serves, so it fails if a sharp photo is put back or a spot is
added without its heads being listed. RunTest runs the whole tool on pictures
it makes itself, in a folder of its own."""
import contextlib
import hashlib
import io
import os
import re
import shutil
import tempfile
import unittest

from PIL import Image, ImageChops, ImageDraw

import blur_faces as b


def checkerboard(size=(240, 200), square=4):
    """A picture with as much fine detail as a picture can have: 4 px squares of black and white."""
    picture = Image.new('RGB', size, 'white')
    draw = ImageDraw.Draw(picture)
    for x in range(0, size[0], square):
        for y in range(0, size[1], square):
            if (x // square + y // square) % 2:
                draw.rectangle((x, y, x + square - 1, y + square - 1), fill='black')
    return picture


class OvalMaskTest(unittest.TestCase):
    def test_white_inside_the_oval_and_black_outside(self):
        mask = b.oval_mask((200, 160), (100, 80, 30, 20))
        self.assertEqual(mask.getpixel((100, 80)), 255)
        self.assertEqual(mask.getpixel((128, 80)), 255)   # just inside, along the wide axis
        self.assertEqual(mask.getpixel((100, 103)), 0)    # just outside, along the narrow one
        self.assertEqual(mask.getpixel((5, 5)), 0)

    def test_scale_shrinks_the_oval_about_its_centre(self):
        # The check looks at the middle of a head only, because the rim of a
        # blurred oval is meant to fade into the sharp picture round it.
        small = b.oval_mask((200, 160), (100, 80, 30, 20), scale=0.5)
        self.assertEqual(small.getpixel((100, 80)), 255)
        self.assertEqual(small.getpixel((120, 80)), 0)


class BlurUnderTest(unittest.TestCase):
    def test_the_patch_loses_its_detail_and_the_rest_keeps_every_pixel(self):
        before = checkerboard()
        after = before.copy()
        face = (120, 100, 20, 20)
        self.assertTrue(b.blur_under(after, b.oval_mask(after.size, face)))
        # The middle of the patch is now an even grey: no edges left.
        self.assertLess(b.detail(after, b.oval_mask(after.size, face, scale=0.6)), b.BLURRED_BELOW)
        self.assertGreater(b.detail(before, b.oval_mask(before.size, face, scale=0.6)), b.BLURRED_BELOW)
        # Far from the patch nothing changed at all. This is what lets the
        # photo be saved with its own settings and stay itself.
        changed = ImageChops.difference(before, after).getbbox()
        self.assertIsNotNone(changed)
        self.assertGreaterEqual(changed[0], 120 - 60)
        self.assertLessEqual(changed[2], 120 + 60)
        self.assertEqual(before.crop((0, 0, 50, 200)).tobytes(), after.crop((0, 0, 50, 200)).tobytes())

    def test_an_empty_mask_changes_nothing(self):
        # A head outside the still's view sends an all-black mask here.
        before = checkerboard()
        after = before.copy()
        self.assertFalse(b.blur_under(after, Image.new('L', after.size, 0)))
        self.assertEqual(before.tobytes(), after.tobytes())

    def test_the_centre_is_fully_replaced_not_mixed_with_the_sharp_picture(self):
        # A feathered mask alone would let half the sharp face show through
        # at the centre of a small head.
        picture = checkerboard()
        b.blur_under(picture, b.oval_mask(picture.size, (120, 100, 8, 8)))
        r, g, bl = picture.getpixel((120, 100))
        self.assertTrue(90 < r < 170, r)


class ThePagesPhotosTest(unittest.TestCase):
    def test_every_spot_on_the_page_has_been_looked_over(self):
        # A new sign button with no entry here would publish a 360 photo
        # nobody checked for faces. An empty list is an entry: it says the
        # photo was looked at and nobody faces the camera.
        on_page = set(b.directions())
        self.assertEqual(on_page, set(b.FACES))
        self.assertGreaterEqual(len(on_page), 3)

    def test_every_oval_lies_inside_its_photo(self):
        for spot, faces in b.FACES.items():
            with Image.open(os.path.join(b.LOOK, f'{spot}-360.jpg')) as sphere:
                width, height = sphere.size
            self.assertEqual((width, height), (4096, 2048), spot)
            for cx, cy, rx, ry in faces:
                self.assertTrue(rx <= cx <= width - rx and ry <= cy <= height - ry, (spot, cx, cy))
                self.assertTrue(6 <= rx <= 60 and 6 <= ry <= 60, (spot, rx, ry))

    def test_every_listed_head_is_blurred_in_the_photos_as_they_stand(self):
        self.assertEqual(b.unblurred(), [])

    def test_every_listed_head_is_blurred_in_the_stills_as_they_stand(self):
        # The still is what shows before the 360 loads, and all that shows
        # without scripts, so it is checked as well as the 360.
        self.assertEqual(b.unblurred_stills(), [])

    def test_the_still_and_the_viewer_show_the_same_size_of_view(self):
        # The stills are cut at the size look.js draws the 360, or the swap
        # from still to 360 would jump and the blur would sit off the head.
        with open(os.path.join(b.SITE, 'assets', 'js', 'look.js'), encoding='utf-8') as file:
            script = file.read()
        view = re.search(r'VIEW = \{ across: ([\d.]+), down: ([\d.]+) \}', script)
        self.assertEqual((float(view.group(1)), float(view.group(2))), (b.STILL['across'], b.STILL['down']))
        for spot in b.FACES:
            with Image.open(os.path.join(b.LOOK, f'{spot}.jpg')) as still:
                self.assertEqual(still.size, (b.STILL['width'], b.STILL['height']), spot)


def files(folder):
    """Every file in a folder, as {name: a fingerprint of its bytes}.

    A fingerprint and not the bytes themselves: when two of these differ,
    unittest writes out the difference, and for megabytes of JPEG that takes
    longer than anyone would wait."""
    found = {}
    for name in sorted(os.listdir(folder)):
        with open(os.path.join(folder, name), 'rb') as file:
            found[name] = hashlib.sha256(file.read()).hexdigest()[:16]
    return found


def quiet(*args, **kwargs):
    """Run the tool without its progress lines, and hand back its exit code."""
    with contextlib.redirect_stdout(io.StringIO()):
        return b.main(*args, **kwargs)


class RunTest(unittest.TestCase):
    """The whole tool, on made-up photos: noise all over, so every oval starts out full of detail."""

    HEAD = (2048, 1024, 24, 24)  # straight ahead, in the middle of the still

    def setUp(self):
        self.look = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.look, True)
        self.page = os.path.join(self.look, 'page.html')

    def spot(self, name, still_matches=True):
        """Make a spot's two pictures: a noisy 360, and its own still or one cut from nothing."""
        sphere = os.path.join(self.look, f'{name}-360.jpg')
        Image.effect_noise((4096, 2048), 70).convert('RGB').save(sphere, 'JPEG', quality=92, subsampling=0)
        still = os.path.join(self.look, f'{name}.jpg')
        if still_matches:
            cut = os.path.join(self.look, f'{name}-cut.png')
            b.to_still(sphere, cut, 0, 0)
            Image.open(cut).convert('RGB').save(still, 'JPEG', quality=92, subsampling=0)
            os.remove(cut)
        else:
            Image.new('RGB', (b.STILL['width'], b.STILL['height']), 'white').save(still, 'JPEG', quality=92)

    def write_page(self, names):
        with open(self.page, 'w', encoding='utf-8') as file:
            file.write(''.join(f'<button class="look__sign" data-spot="{n}" data-yaw="0" data-pitch="0">' for n in names))

    def test_a_first_run_blurs_the_360_and_the_still_and_a_second_changes_nothing(self):
        self.spot('a')
        self.write_page(['a'])
        heads = {'a': [self.HEAD]}
        self.assertEqual(len(b.unblurred(self.look, heads)), 1)
        self.assertEqual(len(b.unblurred_stills(self.look, heads, self.page)), 1)
        self.assertEqual(quiet(['--check'], heads, self.look, self.page), 1)
        self.assertEqual(quiet([], heads, self.look, self.page), 0)
        self.assertEqual(b.unblurred(self.look, heads), [])
        self.assertEqual(b.unblurred_stills(self.look, heads, self.page), [])
        self.assertEqual(quiet(['--check'], heads, self.look, self.page), 0)
        # A second run finds nothing to do and saves nothing: a JPEG saved
        # again loses a little each time.
        after_one = files(self.look)
        self.assertEqual(quiet([], heads, self.look, self.page), 0)
        self.assertEqual(files(self.look), after_one)

    def test_a_spot_that_cannot_be_done_stops_the_run_before_any_picture_is_written(self):
        # "a" is fine and comes first; "b" has a still that was not cut from
        # its 360, so its ovals would land in the wrong place. Nothing may be
        # written, "a" included, or the message would not be true.
        self.spot('a')
        self.spot('b', still_matches=False)
        self.write_page(['a', 'b'])
        before = files(self.look)
        with self.assertRaises(SystemExit) as stopped:
            quiet([], {'a': [self.HEAD], 'b': [self.HEAD]}, self.look, self.page)
        self.assertIn('no picture was changed', str(stopped.exception))
        self.assertEqual(files(self.look), before)

    def test_a_spot_the_page_gives_no_direction_stops_the_run_before_any_picture_is_written(self):
        self.spot('a')
        self.spot('b')
        self.write_page(['a'])
        before = files(self.look)
        with self.assertRaises(SystemExit):
            quiet([], {'a': [self.HEAD], 'b': [self.HEAD]}, self.look, self.page)
        self.assertEqual(files(self.look), before)

    def test_the_pictures_the_page_serves_are_left_alone_by_another_run(self):
        # The real photos are blurred already. The tool is run on a copy.
        for name in os.listdir(b.LOOK):
            shutil.copyfile(os.path.join(b.LOOK, name), os.path.join(self.look, name))
        before = files(self.look)
        self.assertEqual(quiet([], b.FACES, self.look, b.PAGE), 0)
        self.assertEqual(files(self.look), before)


if __name__ == '__main__':
    unittest.main()
