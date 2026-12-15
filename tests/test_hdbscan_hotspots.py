"""Synthetic geographic cases for the contrib HDBSCAN adapter."""

import unittest

import numpy as np
from sklearn.metrics import adjusted_rand_score

from src.hdbscan_hotspots import fit_hdbscan
from src.dbscan_hotspots import EARTH_RADIUS_KM


class HDBSCANSpatialTests(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(42)

    def clusters(self, centers, spread):
        return np.vstack([self.rng.normal(center, sigma, (28,2)) for center,sigma in zip(centers,spread)])

    def experiment(self, name, points):
        rad = points/EARTH_RADIUS_KM
        fits = [fit_hdbscan(rad,8,4,method) for method in ("eom","leaf")]
        for fit in fits:
            self.assertEqual(len(fit.labels),len(points))
            self.assertTrue(np.isfinite(fit.probabilities).all())
            self.assertTrue(((fit.probabilities>=0)&(fit.probabilities<=1)).all())
            self.assertTrue((fit.probabilities[fit.labels==-1]==0).all())
            self.assertEqual(len(fit.estimator.minimum_spanning_tree_.to_numpy()),len(points)-1)
        print(name, [(len(set(f.labels)-{-1}), int((f.labels<0).sum())) for f in fits], flush=True)
        return fits

    def test_separate_dense_and_sparse(self):
        points=self.clusters([[0,0],[12,12]],[.12,.65])
        first,_=self.experiment("Separate densities (expect separated modes)",points)
        groups=[set(first.labels[:28])-{-1},set(first.labels[28:])-{-1}]
        self.assertTrue(all(groups) and groups[0].isdisjoint(groups[1]))

    def test_isolated_points(self):
        points=np.vstack([self.clusters([[0,0],[5,5]],[.15,.2]),[[35,20],[-44,-30]]])
        first,_=self.experiment("Isolated points (expect noise)",points)
        self.assertTrue((first.labels[-2:]==-1).all())

    def test_nearby_densities_reproducible(self):
        points=self.clusters([[0,0],[1,1]],[.06,.35])
        first,_=self.experiment("Nearby densities (EOM/leaf may differ)",points)
        repeated=fit_hdbscan(points/EARTH_RADIUS_KM,8,4,"eom")
        self.assertEqual(adjusted_rand_score(first.labels,repeated.labels),1)
        np.testing.assert_array_equal(first.labels,repeated.labels)

    def test_sparse_chain_inspects_mst(self):
        points=np.vstack([self.clusters([[0,0],[0,14]],[.12,.2]),
                          np.column_stack([np.zeros(10),np.linspace(1,13,10)])])
        first,_=self.experiment("Sparse chain (inspect both selection methods)",points)
        edges=first.estimator.minimum_spanning_tree_.to_numpy()
        self.assertGreater(edges[:,2].max()*EARTH_RADIUS_KM,1)


if __name__=="__main__":
    unittest.main()
