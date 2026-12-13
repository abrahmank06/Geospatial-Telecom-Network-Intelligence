"""Regression checks for distinct-parent connectivity and border assignment."""

import unittest

import numpy as np
from sklearn.metrics import adjusted_rand_score

from src.dbscan_hotspots import EARTH_RADIUS_KM, fit_candidate
from src.parent_aware_dbscan import ParentAwareDBSCAN


def positions(km):
    return np.column_stack([np.zeros(len(km)), np.asarray(km) / EARTH_RADIUS_KM])


class ParentAwareTests(unittest.TestCase):
    def test_one_parent_never_creates_a_core_for_minimum_two(self):
        model = ParentAwareDBSCAN(positions([0, .1, .2, .3, .4]), ["one"] * 5, list("abcde"), 1)
        result = model.fit(1, 2)
        self.assertTrue((result.parent_support == 1).all())
        self.assertTrue((result.labels == -1).all())

    def test_multiple_parents_count_once_and_form_a_cluster(self):
        model = ParentAwareDBSCAN(positions([0, .1, .2, .3]), ["a", "a", "b", "c"], list("abcd"), 1)
        result = model.fit(1, 3)
        self.assertTrue((result.parent_support == 3).all())
        self.assertTrue(result.core.all())
        self.assertTrue((result.labels == 0).all())
        for minimum in [1, 2, 3]:
            self.assertTrue((model.k_distances([minimum])[minimum] <= 1).all())

    def test_ambiguous_border_does_not_bridge_disconnected_clusters(self):
        coords = positions([-.9, -1.2, -1.3, -1.4, .9, 1.2, 1.3, 1.4, 0., 5.])
        ids = np.array(list("abcdefghij"))
        result = ParentAwareDBSCAN(coords, ids, ids, 1).fit(1, 4)
        self.assertTrue(result.core[:8].all())
        self.assertFalse(result.core[8])
        self.assertEqual(result.labels[8], result.labels[0])
        self.assertNotEqual(result.labels[0], result.labels[4])
        self.assertAlmostEqual(result.nearest_core_km[8], .9)
        self.assertEqual(result.labels[9], -1)
        order = np.array([8, 6, 2, 4, 0, 9, 7, 3, 5, 1])
        reordered = ParentAwareDBSCAN(coords[order], ids[order], ids[order], 1).fit(1, 4)
        np.testing.assert_array_equal(reordered.labels[np.argsort(order)], result.labels)

    def test_unique_parent_core_connectivity_matches_dbscan(self):
        coords = positions([-.9, -1.2, -1.3, -1.4, .9, 1.2, 1.3, 1.4, 0., 5.])
        ids = np.array(list("abcdefghij"))
        result = ParentAwareDBSCAN(coords, ids, ids, 1).fit(1, 4)
        labels, core = fit_candidate(coords, 1, 4)
        np.testing.assert_array_equal(result.core, core)
        self.assertEqual(adjusted_rand_score(result.labels[core], labels[core]), 1)


if __name__ == "__main__":
    unittest.main()
