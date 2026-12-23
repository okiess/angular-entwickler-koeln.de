import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseClipPolygon } from '../assets/js/clip-polygon.js';
import { coverCrop } from '../assets/js/cover-crop.js';
import { CUTS, SLAB_COUNT, buildSlabs } from '../assets/js/cuts.js';
import { planJourney, sampleJourney } from '../assets/js/journey.js';
import { damping, rotate, smoothstep } from '../assets/js/math.js';

const still = { yaw: 0, pitch: 0, roll: 0 };
const station = (y, size = 100) => ({ x: y / 10, y, size, cut: [y, 0, 0, 1], dip: 0 });

test('smoothstep stays within 0 and 1', () => {
  assert.equal(smoothstep(-1), 0);
  assert.equal(smoothstep(0.5), 0.5);
  assert.equal(smoothstep(2), 1);
});

test('damping is independent of the frame rate', () => {
  const twoSteps = 1 - (1 - damping(5, 0.01)) ** 2;
  assert.ok(Math.abs(twoSteps - damping(5, 0.02)) < 1e-12);
});

test('rotate keeps the length of a vector', () => {
  const rotated = rotate([1, 2, 3], { yaw: 0.4, pitch: 1.1, roll: -2 });
  assert.ok(Math.abs(Math.hypot(...rotated) - Math.hypot(1, 2, 3)) < 1e-12);
});

test('every cut yields unit normals with positive distances', () => {
  for (const cut of Object.values(CUTS)) {
    const slabs = buildSlabs(cut, { yaw: 0.3, pitch: 0.2, roll: 0.1 });
    assert.equal(slabs.length, SLAB_COUNT * 4);
    for (let i = 0; i < slabs.length; i += 4) {
      assert.ok(Math.abs(Math.hypot(slabs[i], slabs[i + 1], slabs[i + 2]) - 1) < 1e-12);
      assert.ok(slabs[i + 3] > 0);
    }
  }
});

test('stretch moves the horizontal planes outwards', () => {
  const slabs = buildSlabs([0.5, 1, 1, 2], still);
  assert.equal(slabs[3], 0.5);
  assert.equal(slabs[7], 1);
});

test('the journey starts at the first station and ends at the last', () => {
  const journey = planJourney([station(300), station(1500), station(2900)], 800, 3000);
  assert.deepEqual(journey.map(({ focus }) => focus), [0, 1100, 2200]);
  assert.equal(sampleJourney(journey, 0).y, 300);
  assert.equal(sampleJourney(journey, 550).y, 900);
  assert.equal(sampleJourney(journey, 2200).y, 2900);
  assert.equal(sampleJourney(journey, 9999).y, 2900);
});

test('a dip hides the crystal halfway but not at the stations', () => {
  const journey = planJourney([station(300), { ...station(1500), dip: 1 }], 800, 3000);
  assert.equal(sampleJourney(journey, 0).size, 100);
  assert.equal(sampleJourney(journey, 550).size, 0);
  assert.equal(sampleJourney(journey, 1100).size, 100);
});

test('a page without scroll range still has a valid position', () => {
  const journey = planJourney([station(100), station(200)], 800, 600);
  assert.ok(Number.isFinite(sampleJourney(journey, 0).y));
  assert.equal(sampleJourney(planJourney([station(100)], 800, 600), -20).y, 100);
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
