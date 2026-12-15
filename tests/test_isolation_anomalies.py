"""Directional and synthetic Isolation Forest regression tests."""

import unittest
import numpy as np
import pandas as pd

from src import isolation_anomalies as a


class IsolationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rng=np.random.default_rng(42)
        cls.base=pd.DataFrame({
            "avg_d_mbps":rng.normal(30,3,500),"avg_u_mbps":rng.normal(13,2,500),
            "avg_lat_ms":rng.normal(30,3,500),"population_density":rng.uniform(500,2000,500),
        })
        cls.ordinary=cls.base.median().to_frame().T
        cls.training=cls.base[a.METRICS]
        cls.fit=a.fit_forest(cls.training,n_estimators=100,n_jobs=1)
        cls.reference=cls.training*a.DIRECTION

    def performance_case(self, values, expected):
        sample=self.ordinary.assign(**values)
        label=a.directional(sample[a.METRICS]*a.DIRECTION,reference=self.reference).direction.iloc[0]
        self.assertEqual(label,expected)
        before=a.predict(self.fit.model,self.ordinary[a.METRICS]).anomaly_score.iloc[0]
        after=a.predict(self.fit.model,sample[a.METRICS]).anomaly_score.iloc[0]
        self.assertGreater(after,before)

    def test_extreme_low_download(self):
        self.performance_case({"avg_d_mbps":.1},"Adverse")

    def test_extreme_low_upload(self):
        self.performance_case({"avg_u_mbps":.1},"Adverse")

    def test_extreme_latency(self):
        self.performance_case({"avg_lat_ms":500},"Adverse")

    def test_combined_adverse(self):
        self.performance_case({"avg_d_mbps":.1,"avg_u_mbps":.1,"avg_lat_ms":500},"Adverse")

    def test_favourable(self):
        self.performance_case({"avg_d_mbps":120,"avg_u_mbps":80,"avg_lat_ms":1},"Favourable")

    def test_density_only_is_never_adverse_from_density(self):
        altered=self.ordinary.assign(population_density=10**7)
        pd.testing.assert_frame_equal(a.predict(self.fit.model,self.ordinary[a.METRICS]),
                                      a.predict(self.fit.model,altered[a.METRICS]))
        label=a.directional(altered[a.METRICS]*a.DIRECTION,reference=self.reference).direction.iloc[0]
        self.assertEqual(label,"Ambiguous or context-dominated")

    def test_score_and_residual_direction(self):
        changed=self.ordinary.assign(avg_d_mbps=.1,avg_u_mbps=.1,avg_lat_ms=500)
        self.assertTrue(a.directed_residuals(changed,self.ordinary).gt(0).all().all())
        results=self.fit.scores
        np.testing.assert_allclose(results.anomaly_score,-results.score_samples)
        self.assertTrue((results.decision_function==-results.anomaly_score-self.fit.model.offset_).all())
        tied=pd.Series([.6,.6,.6],index=["b","c","a"])
        self.assertEqual(list(a.top_index(tied,1)),["a"])


if __name__=="__main__":
    unittest.main()
