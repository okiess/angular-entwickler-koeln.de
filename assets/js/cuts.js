import { rotate } from './math.js';

/**
 * Every cut is the intersection of the same 13 slabs (pairs of parallel planes),
 * so any cut can morph into any other by interpolating four numbers:
 * [cube distance, octahedron distance, rhombic distance, vertical stretch]
 */
export const CUTS = {
  cube: [0.62, 1.1, 0.9, 1],
  octahedron: [1.1, 0.62, 0.8, 1.22],
  rhombic: [1.1, 0.95, 0.75, 1.1],
  cuboctahedron: [0.72, 0.83, 1.03, 1],
  truncated: [0.84, 0.7, 0.92, 1.12],
  brilliant: [0.86, 0.88, 0.83, 1],
  chamfered: [0.7, 1.05, 0.84, 1.05],
  shard: [0.94, 0.55, 0.68, 1.45],
};

const D = Math.SQRT1_2;
const T = 1 / Math.sqrt(3);

const FAMILIES = [
  { distanceIndex: 0, normals: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] },
  { distanceIndex: 1, normals: [[T, T, T], [-T, T, T], [T, -T, T], [T, T, -T]] },
  {
    distanceIndex: 2,
    normals: [[D, D, 0], [D, -D, 0], [D, 0, D], [D, 0, -D], [0, D, D], [0, D, -D]],
  },
];

export const SLAB_COUNT = 13;

/** Returns the rotated slabs as a flat list of [nx, ny, nz, distance]. */
export const buildSlabs = (cut, rotation) => {
  const stretch = cut[3];
  return FAMILIES.flatMap(({ distanceIndex, normals }) =>
    normals.flatMap(([x, y, z]) => {
      const stretched = [x, y / stretch, z];
      const length = Math.hypot(...stretched);
      const unit = stretched.map((value) => value / length);
      return [...rotate(unit, rotation), cut[distanceIndex] / length];
    }),
  );
};
