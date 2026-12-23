import { clamp, lerp, smoothstep } from './math.js';

const STAGGER = 0.09;
const FLIGHT = 0.75;
/** Short pause after the last word, then all agents celebrate together. */
const PAUSE = 0.4;
const CELEBRATION = 1.15;
/** Height of the joint hop as a share of the word height. */
const HOP = 0.38;
const RETURN = 0.9;
/** Share of the return flight after which an agent dissolves into the lead drone. */
const DISSOLVE = 0.45;

/**
 * Hands one word to each agent. Tasks are word boxes: { x, y, width, height }.
 * All agents work in parallel; wide words take longer to read.
 */
export const planSwarm = (tasks) => {
  const jobs = tasks.map((task, index) => {
    const arriveAt = index * STAGGER + FLIGHT;
    return {
      ...task,
      launchAt: index * STAGGER,
      arriveAt,
      finishAt: arriveAt + clamp(task.width / 380, 0.9, 2.4),
    };
  });
  const celebrateAt = Math.max(...jobs.map(({ finishAt }) => finishAt)) + PAUSE;
  const recallAt = celebrateAt + CELEBRATION;
  return { jobs, celebrateAt, recallAt, endAt: recallAt + RETURN };
};

/** Progress of the joint finish from 0 to 1; 0 before it starts and after the recall. */
export const celebrationAt = (plan, elapsed) => {
  if (elapsed < plan.celebrateAt || elapsed >= plan.recallAt) return 0;
  return (elapsed - plan.celebrateAt) / (plan.recallAt - plan.celebrateAt);
};

/** Where an agent wants to be `elapsed` seconds after the split. `home` is the lead drone. */
export const agentPose = (plan, index, elapsed, home) => {
  const job = plan.jobs[index];
  const isOut = elapsed >= job.launchAt && elapsed < plan.recallAt;
  if (!isOut) {
    const isFlyingHome = elapsed >= plan.recallAt && elapsed < plan.recallAt + RETURN * DISSOLVE;
    return { ...home, scale: isFlyingHome ? 1 : 0, beam: 0, isDone: false };
  }

  const progress = smoothstep((elapsed - job.arriveAt) / (job.finishAt - job.arriveAt));
  // Neighbours read in opposite directions, so the agents spread across the poster.
  const position = index % 2 === 0 ? progress : 1 - progress;
  const isScanning = elapsed >= job.arriveAt && elapsed < job.finishAt;
  return {
    x: job.x + job.width * lerp(0.06, 0.94, position),
    y: job.y - job.height * (0.06 + HOP * Math.sin(celebrationAt(plan, elapsed) * Math.PI)),
    scale: 1,
    beam: isScanning ? 1 : 0,
    isDone: elapsed >= job.finishAt,
  };
};
