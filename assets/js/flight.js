import { clamp, damping, lerp, lerpAll } from './math.js';

const MAX_ROLL = 0.5;
const MAX_PITCH = 0.3;
/** Speed in pixels per second at which the drone leans by one radian. */
const LEAN_SPEED = 1500;
const ROTOR_SPEED = 34;
/** Spring of the antenna: stiffness, friction and how strongly speed changes shake it. */
const ANTENNA = { stiffness: 190, friction: 5.5, shake: 0.0055, limit: 0.75 };
const MAX_SPRING_STEP = 1 / 60;

export const createBody = (overrides) => ({
  x: 0, y: 0, size: 0, gaze: [0, 0], roll: 0, pitch: 0, beam: 0, landed: 0, rotor: 0,
  joy: 0, tilt: 0, speed: 0, antenna: 0, antennaSpeed: 0, ...overrides,
});

/** Lets the antenna swing back against every change of speed. */
const stepAntenna = ({ antenna, antennaSpeed }, speedChange, delta) => {
  let [angle, velocity] = [antenna, antennaSpeed + speedChange * ANTENNA.shake];
  for (let rest = delta; rest > 0; rest -= MAX_SPRING_STEP) {
    const step = Math.min(rest, MAX_SPRING_STEP);
    velocity += (-ANTENNA.stiffness * angle - ANTENNA.friction * velocity) * step;
    angle = clamp(angle + velocity * step, -ANTENNA.limit, ANTENNA.limit);
  }
  return { antenna: angle, antennaSpeed: velocity };
};

/** Moves a drone towards its target; it leans into the direction it accelerates to. */
export const stepBody = (body, target, delta, agility = 6) => {
  if (delta <= 0) return body;
  const follow = damping(agility, delta);
  const settle = damping(5, delta);
  const x = lerp(body.x, target.x, follow);
  const y = lerp(body.y, target.y, follow);
  const speed = (x - body.x) / delta;
  const roll = clamp(speed / LEAN_SPEED, -MAX_ROLL, MAX_ROLL);
  const pitch = clamp((y - body.y) / delta / LEAN_SPEED, -MAX_PITCH, MAX_PITCH);
  const landed = lerp(body.landed, target.landed ?? 0, settle);
  return {
    ...stepAntenna(body, speed - body.speed, delta),
    x,
    y,
    speed,
    joy: lerp(body.joy, target.joy ?? 0, damping(9, delta)),
    tilt: lerp(body.tilt, target.tilt ?? 0, damping(8, delta)),
    size: lerp(body.size, target.size, settle),
    gaze: lerpAll(body.gaze, target.gaze, damping(7, delta)),
    roll: lerp(body.roll, -roll, settle),
    pitch: lerp(body.pitch, pitch, settle),
    beam: lerp(body.beam, target.beam ?? 0, damping(12, delta)),
    landed,
    rotor: body.rotor + ROTOR_SPEED * (1 - landed) * delta,
  };
};
