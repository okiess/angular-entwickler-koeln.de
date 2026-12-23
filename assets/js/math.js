/** Small pure helpers shared by the drone modules. Matrices are column-major 4x4 arrays. */

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const lerp = (from, to, amount) => from + (to - from) * amount;

export const lerpAll = (from, to, amount) => from.map((value, i) => lerp(value, to[i], amount));

export const smoothstep = (amount) => {
  const t = clamp(amount, 0, 1);
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent smoothing factor: higher rates follow the target faster. */
export const damping = (rate, deltaSeconds) => 1 - Math.exp(-rate * deltaSeconds);

export const translation = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

export const rotationX = (angle) => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
};

export const rotationY = (angle) => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
};

export const rotationZ = (angle) => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
};

const multiplyPair = (a, b) =>
  Array.from({ length: 16 }, (_, index) => {
    const row = index % 4;
    const column = index - row;
    return a[row] * b[column] + a[row + 4] * b[column + 1]
      + a[row + 8] * b[column + 2] + a[row + 12] * b[column + 3];
  });

/** Combines matrices; the last one is applied to a point first. */
export const multiply = (...matrices) => matrices.reduce(multiplyPair);
