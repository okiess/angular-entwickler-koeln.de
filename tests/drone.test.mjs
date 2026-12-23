import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseClipPolygon } from '../assets/js/clip-polygon.js';
import { coverCrop } from '../assets/js/cover-crop.js';
import {
  DRONE_WIDTH, FOOT_DEPTH, VERTEX_SIZE, buildAntenna, buildHull, buildLid, buildOrb, buildRotor,
} from '../assets/js/drone-geometry.js';
import { createBody, stepBody } from '../assets/js/flight.js';
import { planJourney, sampleJourney } from '../assets/js/journey.js';
import {
  damping, multiply, rotationX, rotationY, rotationZ, smoothstep, translation,
} from '../assets/js/math.js';
import { cheerPose, curiousTilt } from '../assets/js/mood.js';
import { createPhrase } from '../assets/js/voice.js';
import { agentPose, celebrationAt, planSwarm } from '../assets/js/swarm.js';

const isClose = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not close to ${expected}`);
const station = (y, overrides) => ({
  x: y / 10, y, size: 100, gaze: [0, 0], landed: 0, dip: 0, ...overrides,
});
const word = (x, width) => ({ x, y: 500, width, height: 100 });
const home = { x: 10, y: 20 };

test('smoothstep stays within 0 and 1', () => {
  assert.equal(smoothstep(-1), 0);
  assert.equal(smoothstep(0.5), 0.5);
  assert.equal(smoothstep(2), 1);
});

test('damping is independent of the frame rate', () => {
  isClose(1 - (1 - damping(5, 0.01)) ** 2, damping(5, 0.02));
});

test('matrices are applied from right to left', () => {
  const matrix = multiply(rotationZ(Math.PI / 2), translation(1, 0, 0));
  isClose(matrix[12], 0);
  isClose(matrix[13], 1);
});

test('rotations undo themselves', () => {
  for (const rotation of [rotationX, rotationY, rotationZ]) {
    multiply(rotation(0.7), rotation(-0.7)).forEach((value, i) => isClose(value, i % 5 === 0 ? 1 : 0));
  }
});

test('all meshes consist of whole triangles with unit normals', () => {
  for (const mesh of [buildAntenna(), buildHull(), buildLid(), buildOrb(), buildRotor()]) {
    assert.equal(mesh.length % (VERTEX_SIZE * 3), 0);
    let degenerate = 0;
    for (let i = 0; i < mesh.length; i += VERTEX_SIZE) {
      const length = Math.hypot(mesh[i + 3], mesh[i + 4], mesh[i + 5]);
      if (length === 0) degenerate++;
      else isClose(length, 1, 1e-5);
    }
    assert.equal(degenerate, 0);
  }
});

test('the hull matches its declared width and foot depth', () => {
  const hull = buildHull();
  const axis = (offset) => hull.filter((_, i) => i % VERTEX_SIZE === offset);
  isClose(Math.max(...axis(0)) - Math.min(...axis(0)), DRONE_WIDTH, 0.01);
  isClose(-Math.min(...axis(1)), FOOT_DEPTH, 0.01);
});

test('the journey starts at the first station and ends at the last', () => {
  const journey = planJourney([station(300), station(1500), station(2900)], 800, 3000);
  assert.deepEqual(journey.map(({ focus }) => focus), [0, 1100, 2200]);
  assert.equal(sampleJourney(journey, 0).y, 300);
  assert.equal(sampleJourney(journey, 550).y, 900);
  assert.equal(sampleJourney(journey, 9999).y, 2900);
});

test('a station can rest at another height than its own', () => {
  const journey = planJourney([station(300), station(1200, { focusY: 1500 })], 800, 3000);
  assert.equal(journey[1].focus, 1100);
});

test('a dip hides the drone halfway but not at the stations', () => {
  const journey = planJourney([station(300), station(1500, { dip: 1 })], 800, 3000);
  assert.deepEqual([0, 550, 1100].map((scroll) => sampleJourney(journey, scroll).size), [100, 0, 100]);
});

test('the drone touches down only at the very end', () => {
  const journey = planJourney([station(300), station(1500, { landed: 1 })], 800, 3000);
  assert.deepEqual([0, 550, 1100].map((scroll) => sampleJourney(journey, scroll).landed), [0, 0, 1]);
});

test('a page without scroll range still has a valid position', () => {
  const journey = planJourney([station(100), station(200)], 800, 600);
  assert.ok(Number.isFinite(sampleJourney(journey, 0).y));
  assert.equal(sampleJourney(planJourney([station(100)], 800, 600), -20).y, 100);
});

test('agents launch from the lead, read their word in parallel and return', () => {
  const plan = planSwarm([word(0, 400), word(500, 900)]);
  const [first, second] = plan.jobs;
  assert.ok(second.arriveAt < first.finishAt);
  assert.deepEqual(agentPose(plan, 1, 0, home), { ...home, scale: 0, beam: 0, isDone: false });

  const scanning = agentPose(plan, 0, (first.arriveAt + first.finishAt) / 2, home);
  isClose(scanning.x, 200);
  assert.equal(scanning.beam, 1);
  assert.equal(agentPose(plan, 0, first.finishAt, home).isDone, true);

  const recalled = agentPose(plan, 0, plan.recallAt, home);
  assert.deepEqual([recalled.x, recalled.y, recalled.scale, recalled.isDone], [10, 20, 1, false]);
  assert.equal(agentPose(plan, 0, plan.endAt, home).scale, 0);
});

test('all agents celebrate together after the last word and before the recall', () => {
  const plan = planSwarm([word(0, 400), word(500, 900)]);
  assert.ok(plan.jobs.every(({ finishAt }) => finishAt < plan.celebrateAt));
  assert.equal(celebrationAt(plan, plan.celebrateAt - 0.01), 0);
  assert.equal(celebrationAt(plan, plan.recallAt), 0);

  const middle = (plan.celebrateAt + plan.recallAt) / 2;
  isClose(celebrationAt(plan, middle), 0.5);
  const heights = [0, 1].map((index) => agentPose(plan, index, middle, home).y);
  assert.equal(heights[0], heights[1]);
  assert.ok(heights[0] < agentPose(plan, 0, plan.celebrateAt, home).y);
});

test('a flying drone leans into its direction and settles at the target', () => {
  const target = { x: 600, y: 0, size: 100, gaze: [1, 0], landed: 1 };
  let body = stepBody(createBody(), target, 1 / 60);
  assert.ok(body.roll < 0);
  for (let i = 0; i < 600; i++) body = stepBody(body, target, 1 / 60);
  isClose(body.x, 600, 1e-3);
  isClose(body.roll, 0, 1e-3);
  isClose(body.landed, 1, 1e-3);
});

test('the antenna swings against the movement and comes to rest', () => {
  const target = { x: 600, y: 0, size: 100, gaze: [0, 0] };
  let body = stepBody(createBody(), target, 1 / 60);
  assert.ok(body.antenna > 0);
  for (let i = 0; i < 600; i++) body = stepBody(body, target, 1 / 60);
  isClose(body.antenna, 0, 1e-3);
});

test('the head tilts now and then, to alternating sides', () => {
  assert.ok(curiousTilt(0.8) > 0);
  assert.equal(curiousTilt(4), 0);
  isClose(curiousTilt(6.5 + 0.8), -curiousTilt(0.8));
});

test('a cheer ends exactly where it began', () => {
  assert.deepEqual(cheerPose(-1), { height: 0, turn: 0, joy: 0 });
  assert.deepEqual(cheerPose(1.6), { height: 0, turn: 0, joy: 0 });
  assert.equal(cheerPose(0.5).joy, 1);
  isClose(cheerPose(1.5).turn, Math.PI * 2);
});

test('a phrase is a short sequence of notes that ends on a rising tone', () => {
  const phrase = createPhrase(() => 0.5);
  const last = phrase.at(-1);
  phrase.slice(1).forEach((note, i) => assert.ok(note.start >= phrase[i].start + phrase[i].duration));
  assert.ok(last.to > last.from);
  assert.ok(last.start + last.duration < 1.2);
});

test('clip polygons resolve px and percent coordinates', () => {
  assert.deepEqual(parseClipPolygon('polygon(0px 10px, 100% 0%, 50% 100%)', 200, 80), [
    [0, 10], [200, 0], [100, 80],
  ]);
  assert.equal(parseClipPolygon('none', 200, 80), null);
});

test('cover crop keeps the aspect ratio and honours the position', () => {
  assert.deepEqual(coverCrop(200, 100, 50, 50, 0, 0.5), [0, 0, 100, 100]);
  assert.deepEqual(coverCrop(200, 100, 50, 50, 1, 0.5), [100, 0, 100, 100]);
  assert.deepEqual(coverCrop(100, 200, 100, 100, 0.5, 0.5), [0, 50, 100, 100]);
});
