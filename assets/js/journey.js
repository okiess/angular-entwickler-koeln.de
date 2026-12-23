import { clamp, lerp, lerpAll, smoothstep } from './math.js';

/**
 * Assigns each station the scroll position at which the crystal rests there.
 * Stations are given in document coordinates: { x, y, size, cut, dip }.
 * `dip` (0 to 1) is how much the crystal shrinks halfway to or from a station.
 */
export const planJourney = (stations, viewportHeight, documentHeight) => {
  const maxScroll = Math.max(0, documentHeight - viewportHeight);
  return stations
    .map((station, index) => ({
      ...station,
      focus: index === 0 ? 0 : clamp(station.y - viewportHeight / 2, 0, maxScroll),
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
    cut: lerpAll(from.cut, to.cut, amount),
  };
};
