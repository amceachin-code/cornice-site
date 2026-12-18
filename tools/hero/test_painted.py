"""Tests for the pure helpers in painted.py. Run: python3 -m unittest
test_painted (from tools/hero, with numpy installed)."""
import unittest

import numpy as np

from painted import FADE_M, edge_fade, foot_fade, smooth


class SmoothTest(unittest.TestCase):
    def test_clamps_outside_zero_to_one(self):
        # The fades pass raw distances in; anything past the ends is fully
        # off or fully on, never below 0 or above 1.
        self.assertEqual(float(smooth(np.float64(-3.0))), 0.0)
        self.assertEqual(float(smooth(np.float64(4.0))), 1.0)

    def test_eases_symmetrically(self):
        # Smoothstep: halfway is half, and the curve is mirror symmetric,
        # so a fade in and a fade out meet without a seam.
        self.assertAlmostEqual(float(smooth(np.float64(0.5))), 0.5)
        t = np.linspace(0, 1, 11)
        np.testing.assert_allclose(smooth(t) + smooth(1 - t), 1.0)

    def test_rises_monotonically(self):
        t = np.linspace(0, 1, 101)
        self.assertTrue(np.all(np.diff(smooth(t)) >= 0))


class EdgeFadeTest(unittest.TestCase):
    META = {"width": 10000.0, "height": 8000.0}

    def test_full_inside_and_zero_on_the_border(self):
        me = np.array([5000.0, 0.0, 10000.0, 5000.0])
        mn = np.array([4000.0, 4000.0, 4000.0, 0.0])
        np.testing.assert_allclose(edge_fade(me, mn, self.META), [1, 0, 0, 0])

    def test_nearest_edge_wins(self):
        # Half the fade distance from the west edge, far from the others.
        v = edge_fade(np.array([FADE_M / 2]), np.array([4000.0]), self.META)
        self.assertAlmostEqual(float(v[0]), 0.5)


class FootFadeTest(unittest.TestCase):
    """The painting's lower edge fades into the snow; nothing else does."""

    def layer(self):
        # 120 rows by 200 columns: painted from row 20 down to row 79 on
        # the left half and to row 99 on the right, clear above and below.
        alpha = np.zeros((120, 200), np.uint8)
        alpha[20:80, :100] = 255
        alpha[20:100, 100:] = 255
        return alpha

    def test_the_lower_edge_goes_and_the_inside_stays(self):
        keep = foot_fade(self.layer(), sigma=6)
        self.assertLess(keep[79, 30], 0.1, "the lowest painted row is nearly gone")
        self.assertLess(keep[99, 170], 0.1)
        self.assertAlmostEqual(float(keep[50, 30]), 1.0, places=2)
        self.assertAlmostEqual(float(keep[60, 170]), 1.0, places=2)

    def test_the_fade_rises_steadily_away_from_the_edge(self):
        column = foot_fade(self.layer(), sigma=6)[40:80, 30]
        self.assertTrue(np.all(np.diff(column) <= 1e-9), "more is kept higher up")

    def test_the_top_edge_keeps_its_line(self):
        # A ridge against the sky is the painting's upper edge: untouched.
        keep = foot_fade(self.layer(), sigma=6)
        self.assertAlmostEqual(float(keep[20, 30]), 1.0, places=2)
        self.assertAlmostEqual(float(keep[20, 170]), 1.0, places=2)

    def test_an_empty_column_is_left_alone(self):
        alpha = self.layer()
        alpha[:, 150:] = 0
        keep = foot_fade(alpha, sigma=6)
        self.assertTrue(np.all(keep[:, 190] == 1.0))

    def test_stays_between_zero_and_one(self):
        keep = foot_fade(self.layer(), sigma=6)
        self.assertTrue(np.all((keep >= 0) & (keep <= 1)))


if __name__ == "__main__":
    unittest.main()
