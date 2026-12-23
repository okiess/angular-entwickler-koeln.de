import { smoothstep } from './math.js';

const CURIOUS_EVERY = 6.5;
const CURIOUS_FOR = 1.7;
const CURIOUS_TILT = 0.3;
const CHEER_SECONDS = 1.6;

/** Now and then the drone cocks its head like a puppy, alternating sides. */
export const curiousTilt = (seconds) => {
  const phase = seconds % CURIOUS_EVERY;
  if (phase > CURIOUS_FOR) return 0;
  const side = Math.floor(seconds / CURIOUS_EVERY) % 2 === 0 ? 1 : -1;
  const rise = smoothstep(phase / 0.35) * smoothstep((CURIOUS_FOR - phase) / 0.35);
  return side * CURIOUS_TILT * rise;
};

/** Hop and pirouette after a click: { height, turn, joy }, all zero when it is over. */
export const cheerPose = (seconds) => {
  if (seconds < 0 || seconds >= CHEER_SECONDS) return { height: 0, turn: 0, joy: 0 };
  const progress = seconds / CHEER_SECONDS;
  return {
    height: Math.abs(Math.sin(progress * Math.PI * 2)) * (1 - progress * 0.5),
    turn: smoothstep(progress * 2) * Math.PI * 2,
    joy: 1,
  };
};
