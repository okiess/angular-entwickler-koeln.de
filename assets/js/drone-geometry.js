/**
 * Builds the drone from a few primitives. One unit is roughly half the drone's width.
 * Axes: x right, y up, z towards the viewer. Shading is flat, facets are intended.
 */

const BOTTLE = [0.018, 0.15, 0.13];
const PETROL = [0.035, 0.21, 0.185];
const MINT = [0.60, 0.79, 0.73];
const GRAPHITE = [0.05, 0.09, 0.09];
const MAGENTA = [1, 0.08, 0.5];
const BLUSH = [1, 0.42, 0.66];
const WHITE = [0.95, 1, 0.98];

/** Special glow values: 2 to 3 blinks with its own rhythm, 4 follows the drone's joy. */
const GLOW_BLINK = 2;
const GLOW_BLUSH = 4;

export const ORB_RADIUS = 0.52;
export const ROTOR_RADIUS = 0.215;
/** Overall width of the model, used to convert a size in pixels to a scale. */
export const DRONE_WIDTH = 2.36;
/** Distance from the drone's centre down to the soles of its feet. */
export const FOOT_DEPTH = 0.87;
/** Where the antenna is attached. */
export const ANTENNA_BASE = [0, 0.72, -0.08];

export const ROTOR_HUBS = [
  [0.88, 0.14, 0.36], [-0.88, 0.14, 0.36], [0.88, 0.14, -0.36], [-0.88, 0.14, -0.36],
];

/** Numbers per vertex: position, normal, colour, gloss, glow. */
export const VERTEX_SIZE = 11;

const subtract = (a, b) => a.map((value, i) => value - b[i]);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
const normalize = (v) => {
  const length = Math.hypot(...v) || 1;
  return v.map((value) => value / length);
};

class MeshBuilder {
  constructor() {
    this.vertices = [];
  }

  triangle(a, b, c, { color, gloss = 0.5, glow = 0 }) {
    const normal = normalize(cross(subtract(b, a), subtract(c, a)));
    for (const point of [a, b, c]) this.vertices.push(...point, ...normal, ...color, gloss, glow);
  }

  quad(a, b, c, d, material) {
    this.triangle(a, b, c, material);
    this.triangle(a, c, d, material);
  }

  /**
   * Revolves a profile of [radius, height, material] points; `place` maps to 3D.
   * A material may be a function of the segment index.
   */
  revolve(profile, segments, place, offset = 0) {
    for (let i = 0; i < segments; i++) {
      const from = ((i + offset) / segments) * Math.PI * 2;
      const to = ((i + 1 + offset) / segments) * Math.PI * 2;
      for (let j = 0; j < profile.length - 1; j++) {
        const [r0, h0, material] = profile[j];
        const [r1, h1] = profile[j + 1];
        this.quad(place(r0, h0, from), place(r0, h0, to), place(r1, h1, to), place(r1, h1, from),
          typeof material === 'function' ? material(i) : material);
      }
    }
  }

  /** A square bar from `start` to `end`; sizes are [width, height] at both ends. */
  bar(start, end, startSize, endSize, material) {
    const direction = normalize(subtract(end, start));
    const reference = Math.abs(direction[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
    const side = normalize(cross(direction, reference));
    const up = cross(side, direction);
    const corner = (point, [width, height], sx, sy) =>
      point.map((value, i) => value + (side[i] * sx * width + up[i] * sy * height) / 2);
    const signs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    const near = signs.map(([sx, sy]) => corner(start, startSize, sx, sy));
    const far = signs.map(([sx, sy]) => corner(end, endSize, sx, sy));
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      this.quad(near[i], near[next], far[next], far[i], material);
    }
    this.quad(...near, material);
    this.quad(...far, material);
  }

  build() {
    return new Float32Array(this.vertices);
  }
}

const aroundZ = (r, z, angle) => [r * Math.cos(angle), r * Math.sin(angle), z];
const aroundHub = ([x, y, z]) => (r, h, angle) =>
  [x + r * Math.cos(angle), y + h, z + r * Math.sin(angle)];

const COLLAR_SEGMENTS = 12;

const addCollar = (mesh) => {
  const dark = { color: BOTTLE, gloss: 0.75 };
  // Alternating plates around the eye, like the panels of an astromech dome.
  const plates = (segment) => ({ color: segment % 3 === 1 ? MINT : PETROL, gloss: 0.8 });
  mesh.revolve([
    [0.525, 0.08, { color: GRAPHITE, gloss: 0.3 }],
    [0.535, 0.23, { color: MINT, gloss: 0.8 }],
    [0.6, 0.31, { color: MAGENTA, glow: 0.9 }],
    [0.618, 0.3, plates],
    [0.745, 0.13, dark],
    [0.75, -0.14, dark],
    [0.6, -0.36, { color: GRAPHITE, gloss: 0.4 }],
    [0.53, -0.28, { color: GRAPHITE, gloss: 0.3 }],
    [0.525, 0.08],
  ], COLLAR_SEGMENTS, aroundZ);
};

const addDuct = (mesh, hub) => {
  mesh.revolve([
    [0.225, 0.08, { color: MINT, gloss: 0.7 }],
    [0.255, 0.115, { color: MINT, gloss: 0.7 }],
    [0.3, 0.055, { color: BOTTLE, gloss: 0.75 }],
    [0.295, -0.07, { color: PETROL, gloss: 0.6 }],
    [0.25, -0.11, { color: GRAPHITE, gloss: 0.3 }],
    [0.225, -0.07, { color: GRAPHITE, gloss: 0.3 }],
    [0.225, 0.08],
  ], 16, aroundHub(hub));

  const [x, y, z] = hub;
  const strut = { color: GRAPHITE, gloss: 0.4 };
  mesh.bar([x - 0.235, y - 0.06, z], [x + 0.235, y - 0.06, z], [0.035, 0.03], [0.035, 0.03], strut);
  mesh.bar([x, y - 0.08, z], [x, y + 0.05, z], [0.1, 0.1], [0.07, 0.07], { color: PETROL, gloss: 0.8 });
};

const addArm = (mesh, [x, y, z]) => {
  const side = Math.sign(x);
  const depth = Math.sign(z);
  mesh.bar(
    [side * 0.64, 0.04, depth * 0.06], [x - side * 0.17, y - 0.02, z - depth * 0.17],
    [0.2, 0.18], [0.12, 0.1], { color: PETROL, gloss: 0.8 },
  );
  const front = z + 0.295;
  if (depth > 0) {
    mesh.bar([x - 0.06, y, front], [x + 0.06, y, front], [0.03, 0.05], [0.03, 0.05], { color: MAGENTA, glow: 1 });
  }
};

/** Point on the front bevel of the collar; `share` runs from its inner to its outer edge. */
const onBevel = (angle, share) => {
  const radius = 0.618 + (0.745 - 0.618) * share;
  return [radius * Math.cos(angle), radius * Math.sin(angle), 0.312 - 0.17 * share];
};

/** Manga blush: three slanted strokes per cheek that light up when the drone is happy. */
const addCheeks = (mesh) => {
  for (const side of [-1, 1]) {
    for (const stroke of [-1, 0, 1]) {
      const angle = -Math.PI / 2 + side * (1.06 + stroke * 0.125);
      mesh.bar(
        onBevel(angle - side * 0.03, 0.02), onBevel(angle + side * 0.03, 0.8), [0.04, 0.03], [0.04, 0.03],
        { color: BLUSH, gloss: 0.2, glow: GLOW_BLUSH },
      );
    }
  }
};

/** Status lights above the eye that blink in their own rhythm. */
const addStatusLights = (mesh) => {
  [MINT, MAGENTA, WHITE].forEach((color, index) => {
    const angle = Math.PI / 2 + 0.6 + index * 0.13;
    mesh.bar(
      onBevel(angle, 0.38), onBevel(angle, 0.62), [0.045, 0.03], [0.045, 0.03],
      { color, glow: GLOW_BLINK + index * 0.3 },
    );
  });
};

const addShoulders = (mesh) => {
  for (const side of [-1, 1]) {
    mesh.bar([side * 0.62, 0.05, 0], [side * 0.8, 0.07, 0], [0.42, 0.44], [0.28, 0.24], { color: MINT, gloss: 0.75 });
  }
  mesh.bar([0, 0.69, 0.12], [0, 0.71, -0.3], [0.44, 0.1], [0.26, 0.08], { color: MINT, gloss: 0.75 });
};

/** Two short legs with chunky feet. */
const addFeet = (mesh) => {
  for (const side of [-1, 1]) {
    mesh.bar([side * 0.3, -0.62, -0.02], [side * 0.36, -0.78, 0], [0.15, 0.17], [0.13, 0.15], { color: PETROL, gloss: 0.7 });
    mesh.bar([side * 0.36, -0.82, -0.2], [side * 0.36, -0.82, 0.16], [0.2, 0.1], [0.23, 0.1], { color: MINT, gloss: 0.7 });
    mesh.bar([side * 0.36, -0.82, 0.16], [side * 0.36, -0.845, 0.28], [0.23, 0.1], [0.17, 0.05], { color: MINT, gloss: 0.7 });
  }
};

export const buildHull = () => {
  const mesh = new MeshBuilder();
  addCollar(mesh);
  addShoulders(mesh);
  addFeet(mesh);
  addCheeks(mesh);
  addStatusLights(mesh);
  for (const hub of ROTOR_HUBS) {
    addDuct(mesh, hub);
    addArm(mesh, hub);
  }
  return mesh.build();
};

/** One eyelid as a faceted sphere patch; it turns around the x axis to blink. */
export const buildLid = () => {
  const mesh = new MeshBuilder();
  const radius = 0.542;
  const point = (across, lift) => [
    radius * Math.cos(across),
    radius * Math.sin(across) * Math.sin(lift),
    radius * Math.sin(across) * Math.cos(lift),
  ];
  const columns = 8;
  const rows = [0, 0.09, 0.45, 0.85, 1.25, 1.7];
  for (let i = 0; i < columns; i++) {
    const [a0, a1] = [i, i + 1].map((step) => Math.PI * (0.08 + (0.84 * step) / columns));
    for (let j = 0; j < rows.length - 1; j++) {
      const material = { color: j === 0 ? MINT : BOTTLE, gloss: 0.8 };
      mesh.quad(point(a0, rows[j]), point(a1, rows[j]), point(a1, rows[j + 1]), point(a0, rows[j + 1]), material);
    }
  }
  return mesh.build();
};

/** A springy sprout with a glowing ball at its tip; it sways around its base. */
export const buildAntenna = () => {
  const mesh = new MeshBuilder();
  const joints = [[0, 0, 0], [0.02, 0.12, 0], [0.07, 0.23, 0], [0.15, 0.31, 0]];
  for (let i = 0; i < joints.length - 1; i++) {
    const [from, to] = [0.05 - i * 0.01, 0.04 - i * 0.01];
    mesh.bar(joints[i], joints[i + 1], [from, from], [to, to], { color: BOTTLE, gloss: 0.7 });
  }
  const ball = Array.from({ length: 7 }, (_, i) => {
    const polar = 0.02 + (i / 6) * (Math.PI - 0.04);
    return [0.075 * Math.sin(polar), 0.075 * Math.cos(polar), { color: MAGENTA, gloss: 0.5, glow: 0.8 }];
  });
  mesh.revolve(ball, 10, aroundHub([0.18, 0.36, 0]));
  return mesh.build();
};

/** Three blades around the y axis. */
export const buildRotor = () => {
  const mesh = new MeshBuilder();
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const [x, z] = [Math.cos(angle), Math.sin(angle)];
    mesh.bar(
      [x * 0.03, 0.075, z * 0.03], [x * ROTOR_RADIUS, 0.085, z * ROTOR_RADIUS],
      [0.085, 0.014], [0.05, 0.008], { color: MINT, gloss: 0.6 },
    );
  }
  return mesh.build();
};

/** Flat disc that shows the motion blur of a running rotor. */
export const buildRotorDisc = () => {
  const mesh = new MeshBuilder();
  const place = aroundHub([0, 0.085, 0]);
  mesh.revolve([[0, 0, { color: MINT }], [ROTOR_RADIUS, 0]], 24, place);
  return mesh.build();
};

/** Smooth sphere; its normals equal its directions, so refraction stays continuous. */
export const buildOrb = () => {
  const [rings, segments] = [28, 40];
  const vertices = [];
  const push = (ring, segment) => {
    const polar = (ring / rings) * Math.PI;
    const around = (segment / segments) * Math.PI * 2;
    const direction = [
      Math.sin(polar) * Math.cos(around), Math.cos(polar), Math.sin(polar) * Math.sin(around),
    ];
    vertices.push(...direction.map((value) => value * ORB_RADIUS), ...direction, ...MINT, 1, 0);
  };
  for (let ring = 0; ring < rings; ring++) {
    for (let segment = 0; segment < segments; segment++) {
      push(ring, segment); push(ring + 1, segment); push(ring + 1, segment + 1);
      push(ring, segment); push(ring + 1, segment + 1); push(ring, segment + 1);
    }
  }
  return new Float32Array(vertices);
};
