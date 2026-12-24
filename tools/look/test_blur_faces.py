"""Tests for blur_faces.py. Run: python3 -m unittest test_blur_faces (from
tools/look, with Pillow installed). The last class reads the photos the page
serves, so it fails if a sharp photo is put back or a spot is added without
its heads being listed."""
import os
import re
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


if __name__ == '__main__':
    unittest.main()
