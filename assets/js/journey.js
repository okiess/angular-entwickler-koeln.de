import { clamp, lerp, lerpAll, smoothstep } from './math.js';

/**
 * Assigns each station the scroll position at which the drone rests there.
 * Stations are given in document coordinates: { x, y, size, gaze, landed, dip }.
 * `focusY` rests the drone when that height is centred, instead of its own.
 * `landed` (0 or 1) parks the drone with its rotors off.
 * `dip` (0 to 1) is how much the drone shrinks halfway to or from a station.
 */
export const planJourney = (stations, viewportHeight, documentHeight) => {
  const maxScroll = Math.max(0, documentHeight - viewportHeight);
  return stations
    .map((station, index) => ({
      ...station,
      focus: index === 0 ? 0 : clamp((station.focusY ?? station.y) - viewportHeight / 2, 0, maxScroll),
    }))
    .sort((a, b) => a.focus - b.focus);
};

/** Interpolates between the two stations around `scroll`. */
export const sampleJourney = (journey, scroll) => {
  const nextIndex = journey.findIndex((station) => station.focus > scroll);
  if (nextIndex === 0) return journey[0];
  if (nextIndex === -1) return journey[journey.length - 1];

  const from = journey[nextIndex - 1];
  const to = journey[nextIndex];
  const amount = smoothstep((scroll - from.focus) / (to.focus - from.focus));
  const dip = Math.max(from.dip, to.dip);
  return {
    x: lerp(from.x, to.x, amount),
    y: lerp(from.y, to.y, amount),
    size: lerp(from.size, to.size, amount) * (1 - dip * clamp(8 * amount * (1 - amount), 0, 1)),
    gaze: lerpAll(from.gaze, to.gaze, amount),
    // Touchdown happens only on the last few percent of the approach.
    landed: smoothstep((lerp(from.landed, to.landed, amount) - 0.9) / 0.1),
  };
};
