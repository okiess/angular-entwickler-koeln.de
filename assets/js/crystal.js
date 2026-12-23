import { CrystalRenderer } from './crystal-renderer.js';
import { CUTS, buildSlabs } from './cuts.js';
import { planJourney, sampleJourney } from './journey.js';
import { clamp, damping, lerp, lerpAll } from './math.js';
import { PagePainter } from './page-painter.js';

const MAX_PIXEL_RATIO = 2;
/** Facet edges need supersampling on standard displays. */
const START_PIXEL_RATIO = 1.5;
const MIN_PIXEL_RATIO = 0.75;
const SLOW_FRAME_SECONDS = 1 / 40;
const IDLE_SPIN = 0.16;
/** Slightly smaller under the pointer, so the word it is held over stays readable. */
const HELD_SCALE = 0.8;
const REST_ROTATION = { yaw: 0.55, pitch: 0.42, roll: 0.12 };
/** Repaint the scenery this long after a hover, so colour transitions show up in the glass. */
const HOVER_REPAINT_MS = 450;

/** Moves the crystal along the `data-cut` stations and lets the pointer pick it up. */
class Crystal {
  constructor(canvas, renderer) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.painter = new PagePainter(document.querySelector('[data-refracted]'));
    this.stations = [...document.querySelectorAll('[data-cut]')];
    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.rotation = { ...REST_ROTATION };
    this.lean = { x: 0, y: 0 };
    this.pointer = { x: 0, y: 0 };
    this.held = null;
    this.state = null;
    this.spinBoost = 0;
    this.slowFrames = 0;
    this.repaintUntil = 0;
    this.paintedScroll = null;
  }

  start() {
    this.layout();
    this.listen();
    this.canvas.classList.add('is-ready');
    this.schedule();
  }

  listen() {
    const relayout = () => {
      this.layout();
      this.schedule();
    };
    new ResizeObserver(relayout).observe(document.body);
    window.addEventListener('resize', relayout);
    window.addEventListener('scroll', () => this.schedule(), { passive: true });
    this.motion.addEventListener('change', relayout);
    window.addEventListener('pointermove', (event) => this.onPointerMove(event), { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { this.held = null; });
    for (const image of document.images) {
      image.addEventListener('load', () => this.repaintForTransition());
    }
    document.addEventListener('focusin', () => this.repaintForTransition());
    document.addEventListener('focusout', () => this.repaintForTransition());
  }

  layout() {
    this.painter.measure();
    this.paintedScroll = null;
    const stations = this.stations.map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        x: rect.left + rect.width / 2 + window.scrollX,
        y: rect.top + rect.height / 2 + window.scrollY,
        size: rect.width,
        cut: CUTS[element.dataset.cut],
        dip: Number(getComputedStyle(element).getPropertyValue('--dip')),
      };
    });
    this.journey = planJourney(stations, window.innerHeight, document.documentElement.scrollHeight);
    const maxDiameter = Math.max(...stations.map(({ size }) => size));
    const pixelRatio = clamp(window.devicePixelRatio || 1, START_PIXEL_RATIO, MAX_PIXEL_RATIO);
    this.renderer.resize(maxDiameter, Math.min(pixelRatio, this.renderer.pixelRatio ?? pixelRatio));
  }

  onPointerMove(event) {
    if (event.pointerType !== 'mouse' || this.motion.matches) return;
    this.spinBoost = clamp(this.spinBoost + Math.abs(event.movementX) * 0.004, 0, 1.6);
    this.pointer = { x: event.clientX, y: event.clientY };
    const zone = event.target instanceof Element ? event.target.closest('[data-pick-up]') : null;
    if (zone !== this.held) this.repaintForTransition();
    this.held = zone;
  }

  repaintForTransition() {
    this.repaintUntil = performance.now() + HOVER_REPAINT_MS;
    this.schedule();
  }

  schedule() {
    this.frame ??= requestAnimationFrame((now) => {
      this.frame = null;
      this.tick(now);
    });
  }

  tick(now) {
    const delta = Math.min((now - (this.lastFrame ?? now)) / 1000, 0.1);
    this.lastFrame = now;
    if (this.motion.matches) this.holdStill();
    else this.animate(delta, now);
    this.draw(now);
    if (!this.motion.matches || now < this.repaintUntil) this.schedule();
  }

  /** Reduced motion: the crystal stays at its first station and scrolls with the page. */
  holdStill() {
    const { x, y, size, cut } = this.journey[0];
    this.state = { x, y: y - window.scrollY, size, cut };
    this.rotation = { ...REST_ROTATION };
  }

  animate(delta, now) {
    this.adaptQuality(delta);
    const target = this.findTarget(now);
    this.state ??= { ...target, size: 0, cut: CUTS.cube };

    const follow = damping(this.held ? 9 : 6, delta);
    const morph = damping(3.2, delta);
    this.state = {
      x: lerp(this.state.x, target.x, follow),
      y: lerp(this.state.y, target.y, follow),
      size: lerp(this.state.size, target.size, morph),
      cut: lerpAll(this.state.cut, target.cut, morph),
    };

    const scrolled = window.scrollY - (this.lastScroll ?? window.scrollY);
    this.lastScroll = window.scrollY;
    this.spinBoost *= Math.exp(-1.8 * delta);
    this.rotation.yaw += (IDLE_SPIN + this.spinBoost) * delta + scrolled * 0.0016;

    const leanX = this.pointer.x / window.innerWidth - 0.5;
    const leanY = this.pointer.y / window.innerHeight - 0.5;
    this.lean.x = lerp(this.lean.x, leanX, morph);
    this.lean.y = lerp(this.lean.y, leanY, morph);
    this.rotation.pitch = REST_ROTATION.pitch + this.lean.y * 0.5 + Math.sin(now * 0.00031) * 0.12;
    this.rotation.roll = REST_ROTATION.roll - this.lean.x * 0.4;
  }

  findTarget(now) {
    const sample = sampleJourney(this.journey, window.scrollY);
    if (this.held) {
      const cut = CUTS[this.held.dataset.pickUp] ?? sample.cut;
      return { ...this.pointer, size: sample.size * HELD_SCALE, cut };
    }
    const hover = Math.sin(now * 0.0009) * sample.size * 0.025;
    return { ...sample, y: sample.y - window.scrollY + hover };
  }

  /** Lowers the resolution step by step on devices that cannot keep up. */
  adaptQuality(delta) {
    this.slowFrames = delta > SLOW_FRAME_SECONDS ? this.slowFrames + 1 : 0;
    if (this.slowFrames < 20 || this.renderer.pixelRatio <= MIN_PIXEL_RATIO) return;
    this.renderer.setPixelRatio(Math.max(MIN_PIXEL_RATIO, this.renderer.pixelRatio * 0.75));
    this.slowFrames = 0;
  }

  draw(now) {
    const scroll = window.scrollY;
    if (scroll !== this.paintedScroll || now < this.repaintUntil) {
      this.painter.paint(scroll);
      this.renderer.uploadPage(this.painter.canvas);
      this.paintedScroll = scroll;
    }
    this.renderer.render({
      ...this.state,
      slabs: buildSlabs(this.state.cut, this.rotation),
      viewportWidth: this.painter.width,
      viewportHeight: this.painter.height,
    });
  }
}

const startCrystal = async () => {
  const canvas = document.querySelector('[data-crystal]');
  const renderer = CrystalRenderer.create(canvas);
  if (!renderer) return;
  canvas.addEventListener('webglcontextlost', () => { canvas.hidden = true; });
  await document.fonts.ready;
  new Crystal(canvas, renderer).start();
};

startCrystal();
