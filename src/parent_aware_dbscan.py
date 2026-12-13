"""A DBSCAN variant whose core criterion counts distinct parent labels."""

from dataclasses import dataclass
from time import perf_counter

import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from sklearn.neighbors import BallTree

from .dbscan_hotspots import EARTH_RADIUS_KM


@dataclass(frozen=True)
class ParentAwareResult:
    labels: np.ndarray
    core: np.ndarray
    parent_support: np.ndarray
    nearest_core_km: np.ndarray
    fit_seconds: float


class ParentAwareDBSCAN:
    """Cache geodesic neighbourhoods across fits on the same labelled points."""

    def __init__(self, coordinates_rad, parents, point_ids, max_epsilon_km):
        coordinates_rad = np.asarray(coordinates_rad, dtype=float)
        parents = np.asarray(list(parents), dtype=str)
        point_ids = np.asarray(list(point_ids), dtype=str)
        if (coordinates_rad.shape != (len(parents), 2) or len(parents) != len(point_ids)
                or not np.isfinite(coordinates_rad).all()
                or (np.abs(coordinates_rad) > [np.pi / 2, np.pi]).any()
                or len(np.unique(point_ids)) != len(point_ids)):
            raise ValueError("Expected valid radians and one unique point ID per observation.")
        if not np.isfinite(max_epsilon_km) or max_epsilon_km <= 0:
            raise ValueError("The maximum epsilon must be positive.")
        self.order = np.argsort(point_ids)
        self.coordinates = coordinates_rad[self.order]
        self.parent_count = len(np.unique(parents))
        self.parents = np.unique(parents[self.order], return_inverse=True)[1]
        self.max_epsilon_km = max_epsilon_km
        self.tree = BallTree(self.coordinates, metric="haversine") if len(self.order) else None
        self._cached_epsilon = None
        self._edges = None

    def _restore(self, values):
        restored = np.empty_like(values)
        restored[self.order] = values
        return restored

    def neighbourhoods(self, epsilon_km):
        """Retrieve directed neighbourhood edges, including each point itself."""
        if not 0 < epsilon_km <= self.max_epsilon_km:
            raise ValueError("Epsilon must be positive and within the configured grid.")
        if self._cached_epsilon == epsilon_km:
            return self._edges
        if self.tree is None:
            self._edges = (np.array([], dtype=int), np.array([], dtype=int),
                           np.array([], dtype=float), np.array([], dtype=int))
        else:
            neighbours, distances = self.tree.query_radius(
                self.coordinates, r=epsilon_km / EARTH_RADIUS_KM,
                return_distance=True,
            )
            source = np.repeat(np.arange(len(self.order)), [len(row) for row in neighbours])
            target = np.concatenate(neighbours)
            distances_km = np.concatenate(distances) * EARTH_RADIUS_KM
            # Encode (point, parent) before deduplicating. Repeated children
            # retain their graph edges but contribute one count to core support.
            support = np.bincount(
                np.unique(source * self.parent_count + self.parents[target]) // self.parent_count,
                minlength=len(self.order),
            )
            self._edges = (source, target, distances_km, support)
        self._cached_epsilon = epsilon_km
        return self._edges

    def fit(self, epsilon_km, min_parents):
        """Connect only core neighbours and attach borders to their nearest core."""
        if min_parents < 1 or int(min_parents) != min_parents:
            raise ValueError("The minimum distinct-parent count must be a positive integer.")
        started = perf_counter()
        source, target, distances, support = self.neighbourhoods(epsilon_km)
        core = support >= min_parents
        labels = np.full(len(core), -1, dtype=int)
        nearest = np.full(len(core), np.inf)
        if core.any():
            core_edges = core[source] & core[target]
            core_positions = np.flatnonzero(core)
            positions = np.cumsum(core) - 1
            graph = coo_matrix(
                (np.ones(core_edges.sum(), dtype=bool),
                 (positions[source[core_edges]], positions[target[core_edges]])),
                shape=(len(core_positions), len(core_positions)),
            ).tocsr()
            _, labels[core_positions] = connected_components(graph, directed=False)
            nearest[core] = 0
            border_edges = ~core[source] & core[target]
            border_source = source[border_edges]
            border_target = target[border_edges]
            distance = distances[border_edges]
            # Sort by source, distance, then canonical core ID. Only the first
            # edge per border is used; borders never join core components.
            order = np.lexsort((border_target, distance, border_source))
            _, first = np.unique(border_source[order], return_index=True)
            picked = order[first]
            labels[border_source[picked]] = labels[border_target[picked]]
            nearest[border_source[picked]] = distance[picked]
        return ParentAwareResult(
            self._restore(labels), self._restore(core), self._restore(support),
            self._restore(nearest), perf_counter() - started,
        )

    def k_distances(self, minimums, batch_size=512):
        """Distance to the kth distinct parent, including the point's own parent."""
        minimums = sorted(set(minimums))
        if not minimums or minimums[0] < 1 or minimums[-1] > self.parent_count:
            raise ValueError("Requested K must be within the number of available parents.")
        results = np.full((len(self.order), len(minimums)), np.nan)
        # Grow neighbour queries only for points that still need more parents.
        for start in range(0, len(self.order), batch_size):
            pending = np.arange(start, min(start + batch_size, len(self.order)))
            count = min(len(self.order), max(32, minimums[-1]))
            while len(pending):
                distances, neighbours = self.tree.query(self.coordinates[pending], k=count)
                unresolved = []
                for index, distance, near in zip(pending, distances, neighbours):
                    _, first = np.unique(self.parents[near], return_index=True)
                    if len(first) < minimums[-1]:
                        unresolved.append(index)
                        continue
                    results[index] = distance[np.sort(first)[np.array(minimums) - 1]] * EARTH_RADIUS_KM
                pending = np.array(unresolved, dtype=int)
                count = min(len(self.order), count * 2)
        return {minimum: self._restore(results[:, i]) for i, minimum in enumerate(minimums)}
