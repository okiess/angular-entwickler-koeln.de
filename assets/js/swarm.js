import { clamp, lerp, smoothstep } from './math.js';

const STAGGER = 0.09;
const FLIGHT = 0.75;
const HOLD = 0.55;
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
  const recallAt = Math.max(...jobs.map(({ finishAt }) => finishAt)) + HOLD;
  return { jobs, recallAt, endAt: recallAt + RETURN };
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
    y: job.y - job.height * 0.06,
    scale: 1,
    beam: isScanning ? 1 : 0,
    isDone: elapsed >= job.finishAt,
  };
};
