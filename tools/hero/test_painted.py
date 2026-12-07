"""Tests for the pure helpers in painted.py. Run: python3 -m unittest
test_painted (from tools/hero, with numpy installed)."""
import unittest

import numpy as np

from painted import FADE_M, edge_fade, smooth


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


if __name__ == "__main__":
    unittest.main()
