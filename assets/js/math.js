/** Small pure helpers shared by the crystal modules. */

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const lerp = (from, to, amount) => from + (to - from) * amount;

export const lerpAll = (from, to, amount) => from.map((value, i) => lerp(value, to[i], amount));

export const smoothstep = (amount) => {
  const t = clamp(amount, 0, 1);
  return t * t * (3 - 2 * t);
};

/** Frame-rate independent smoothing factor: `rate` is the share covered per second (exponential). */
export const damping = (rate, deltaSeconds) => 1 - Math.exp(-rate * deltaSeconds);

/** Rotates a vector around the y axis (yaw), then the x axis (pitch), then the z axis (roll). */
export const rotate = ([x, y, z], { yaw, pitch, roll }) => {
  const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
  const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
  const y2 = y * Math.cos(pitch) - z1 * Math.sin(pitch);
  const z2 = y * Math.sin(pitch) + z1 * Math.cos(pitch);
  return [
    x1 * Math.cos(roll) - y2 * Math.sin(roll),
    x1 * Math.sin(roll) + y2 * Math.cos(roll),
    z2,
  ];
};
