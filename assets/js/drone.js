import { DroneRenderer } from './drone-renderer.js';
import { createBody, stepBody } from './flight.js';
import { planJourney, sampleJourney } from './journey.js';
import { clamp, damping, lerpAll, smoothstep } from './math.js';
import { cheerPose, curiousTilt } from './mood.js';
import { PagePainter } from './page-painter.js';
import { agentPose, celebrationAt, planSwarm } from './swarm.js';
import { DroneVoice } from './voice.js';

const MAX_PIXEL_RATIO = 2;
const SLOW_FRAME_SECONDS = 1 / 40;
/** Repaint the scenery this long after a colour change, so transitions show up in the lens. */
const REPAINT_MS = 450;
/** The eye follows the mouse this long after it last moved. */
const ATTENTION_MS = 2500;
/** Slightly smaller under the pointer, so the word it is held over stays readable. */
const HELD_SCALE = 0.7;
const LEAD_SCALE = 1.5;
const LOOK_DOWN = [0, -1];
const LOOK_AHEAD = [0, 0];

const centerY = ({ top, height }) => top + height / 2 + window.scrollY;

/** Flies the lead drone along its stations and splits it into a swarm at the skills. */
class DronePilot {
  constructor(canvas, renderer) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.painter = new PagePainter(document.querySelector('[data-refracted]'));
    this.stationElements = [...document.querySelectorAll('[data-gaze]')];
    this.taskElements = [...document.querySelectorAll('[data-task]')];
    this.poster = document.querySelector('[data-poster]');
    this.leadIndex = this.taskElements.findIndex((element) => element.dataset.task === 'lead');
    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.pointer = { x: 0, y: 0, movedAt: -Infinity };
    this.voice = new DroneVoice();
    this.cheeredAt = -Infinity;
    this.held = null;
    this.lead = null;
    this.agents = [];
    this.swarm = null;
    this.isSwarmReady = true;
    this.bounce = [0, 0, 0];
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
    this.motion.addEventListener('change', () => {
      this.endSwarm();
      relayout();
    });
    window.addEventListener('pointermove', (event) => this.onPointerMove(event), { passive: true });
    window.addEventListener('click', (event) => this.onClick(event));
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
    const stations = this.stationElements.map((element) => {
      const rect = element.getBoundingClientRect();
      const y = centerY(rect);
      const focused = element.dataset.focus && document.querySelector(element.dataset.focus);
      return {
        x: rect.left + rect.width / 2 + window.scrollX,
        y,
        focusY: focused ? centerY(focused.getBoundingClientRect()) : y,
        size: rect.width,
        gaze: element.dataset.gaze.split(' ').map(Number),
        landed: 'landing' in element.dataset ? 1 : 0,
        dip: Number(getComputedStyle(element).getPropertyValue('--dip')),
      };
    });
    this.journey = planJourney(stations, window.innerHeight, document.documentElement.scrollHeight);
    this.agentSize = clamp(window.innerWidth * 0.085, 58, 150);

    if (this.taskElements.length > 0) {
      this.swarmPlan = planSwarm(this.taskElements.map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return { x: left + window.scrollX, y: top + window.scrollY, width, height };
      }));
    }
    this.renderer.resize(
      this.painter.width, this.painter.height, Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
    );
  }

  onPointerMove(event) {
    if (event.pointerType !== 'mouse' || this.motion.matches) return;
    this.pointer = { x: event.clientX, y: event.clientY, movedAt: performance.now() };
    const zone = event.target instanceof Element ? event.target.closest('[data-pick-up]') : null;
    if (zone !== this.held) this.repaintForTransition();
    this.held = zone;
    document.documentElement.classList.toggle(
      'is-touching-drone', this.isTouching(event.clientX, event.clientY),
    );
  }

  /** Poking the drone makes it chirp and hop; links keep working as usual. */
  onClick(event) {
    const isLink = event.target instanceof Element && event.target.closest('a');
    if (isLink || this.motion.matches || !this.isTouching(event.clientX, event.clientY)) return;
    this.cheeredAt = performance.now();
    this.voice.speak();
  }

  isTouching(x, y) {
    return this.lead !== null && Math.hypot(x - this.lead.x, y - this.lead.y) < this.lead.size * 0.36;
  }

  repaintForTransition() {
    this.repaintUntil = performance.now() + REPAINT_MS;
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
    this.draw(delta, now);
    if (!this.motion.matches || now < this.repaintUntil) this.schedule();
  }

  /** Reduced motion: the drone stays at its first station and scrolls with the page. */
  holdStill() {
    const { x, y, size, gaze } = this.journey[0];
    this.lead = createBody({ x, y: y - window.scrollY, size, gaze });
    this.agents = [];
  }

  animate(delta, now) {
    this.adaptQuality(delta);
    this.updateSwarm(delta);
    const target = this.findLeadTarget(now);
    this.lead ??= createBody({ ...target, y: target.y - window.innerHeight * 0.5, size: 0 });
    this.lead = stepBody(this.lead, target, delta, this.held ? 8 : 5.5);
    this.animateAgents(delta);
  }

  findLeadTarget(now) {
    const sample = sampleJourney(this.journey, window.scrollY);
    const sway = Math.sin(now * 0.0011) * sample.size * 0.02 * (1 - sample.landed);
    const station = { ...sample, y: sample.y - window.scrollY + sway };
    const isWatchingPointer = now - this.pointer.movedAt < ATTENTION_MS;
    const gaze = isWatchingPointer ? this.gazeAtPointer() : sample.gaze;

    if (this.swarm) {
      const pose = this.poseFor(this.leadIndex, station);
      const isWorking = this.swarm.elapsed < this.swarmPlan.recallAt;
      if (isWorking) {
        return {
          ...pose, size: this.agentSize * LEAD_SCALE, gaze: this.swarmGaze(), joy: this.swarmJoy(pose),
        };
      }
    }
    if (this.held) {
      const { x, y } = this.pointer;
      return { x, y, size: sample.size * HELD_SCALE, gaze: LOOK_AHEAD, joy: this.cheer(now).joy };
    }
    return {
      ...station,
      gaze,
      joy: this.cheer(now).joy,
      tilt: curiousTilt(now / 1000) * (1 - sample.landed),
    };
  }

  gazeAtPointer() {
    const { x, y } = this.lead ?? this.pointer;
    const reach = window.innerWidth * 0.35;
    return [clamp((this.pointer.x - x) / reach, -1, 1), clamp((y - this.pointer.y) / reach, -1, 1)];
  }

  /** The swarm starts once per visit, as soon as "Agentic Coding" is well in view. */
  updateSwarm(delta) {
    if (!this.swarmPlan) return;
    const lead = this.swarmPlan.jobs[this.leadIndex];
    const height = (lead.y + lead.height / 2 - window.scrollY) / window.innerHeight;
    const isInView = height > 0.12 && height < 0.86;
    if (height < -0.4 || height > 1.4) this.isSwarmReady = true;

    if (!this.swarm && this.isSwarmReady && isInView) {
      this.swarm = { elapsed: 0 };
      this.isSwarmReady = false;
      this.agents = this.taskElements.map(() => createBody({ ...this.lead, size: 0 }));
    }
    if (!this.swarm) return;

    this.swarm.elapsed += delta;
    if (!isInView) this.swarm.elapsed = Math.max(this.swarm.elapsed, this.swarmPlan.recallAt);
    this.toggle(this.poster, 'is-complete', this.celebration() > 0);
    if (this.swarm.elapsed >= this.swarmPlan.endAt) this.endSwarm();
  }

  endSwarm() {
    this.swarm = null;
    this.agents = [];
    this.taskElements.forEach((element) => this.toggle(element, 'is-scanned', false));
    if (this.poster) this.toggle(this.poster, 'is-complete', false);
  }

  celebration() {
    return this.swarm ? celebrationAt(this.swarmPlan, this.swarm.elapsed) : 0;
  }

  /** Agents watch their word while reading and look up at the visitor to celebrate. */
  swarmGaze() {
    return this.celebration() > 0 ? LOOK_AHEAD : LOOK_DOWN;
  }

  /** An agent smiles as soon as its own word is done. */
  swarmJoy({ isDone }) {
    return isDone ? 1 : 0;
  }

  cheer(now) {
    return cheerPose((now - this.cheeredAt) / 1000);
  }

  toggle(element, className, isActive) {
    if (element.classList.contains(className) === isActive) return;
    element.classList.toggle(className, isActive);
    this.repaintForTransition();
  }

  /** Swarm pose in viewport coordinates; also colours the word once it has been read. */
  poseFor(index, home) {
    const documentHome = { x: home.x, y: home.y + window.scrollY };
    const pose = agentPose(this.swarmPlan, index, this.swarm.elapsed, documentHome);
    this.toggle(this.taskElements[index], 'is-scanned', pose.isDone);
    return { ...pose, y: pose.y - window.scrollY };
  }

  animateAgents(delta) {
    if (!this.swarm) return;
    this.agents = this.agents.map((agent, index) => {
      if (index === this.leadIndex) return agent;
      const pose = this.poseFor(index, this.lead);
      const target = { ...pose, size: this.agentSize * pose.scale, gaze: this.swarmGaze(), joy: this.swarmJoy(pose) };
      return stepBody(agent, target, delta, 7);
    });
  }

  /** Lowers the resolution step by step on devices that cannot keep up. */
  adaptQuality(delta) {
    this.slowFrames = delta > SLOW_FRAME_SECONDS ? this.slowFrames + 1 : 0;
    if (this.slowFrames < 20) return;
    this.renderer.reduceQuality();
    this.slowFrames = 0;
  }

  draw(delta, now) {
    const scroll = window.scrollY;
    if (scroll !== this.paintedScroll || now < this.repaintUntil) {
      this.painter.paint(scroll);
      this.renderer.uploadPage(this.painter.canvas);
      this.paintedScroll = scroll;
    }
    const surroundings = this.painter.colorAt(this.lead.x, this.lead.y + scroll);
    this.bounce = lerpAll(this.bounce, surroundings, this.motion.matches ? 1 : damping(4, delta));

    const agents = this.agents.map((agent, index) => this.dress(agent, index, now));
    agents.splice(this.leadIndex, 1);
    this.renderer.render([...agents, this.dress(this.lead, this.leadIndex, now)]);
  }

  /** Adds everything that only matters for drawing. */
  dress(body, index, now) {
    const job = this.swarmPlan?.jobs[index];
    const { height, turn } = index === this.leadIndex ? this.cheer(now) : cheerPose(-1);
    return {
      ...body,
      y: body.y - height * body.size * 0.16,
      time: this.motion.matches ? 0 : now / 1000 + index * 1.7,
      bounce: this.bounce,
      spin: smoothstep(this.celebration()) * Math.PI * 2 + turn,
      // Smiling eyes stay open, otherwise both lids would cross.
      openness: Math.max(
        body.joy, this.blink(now + index * 700) * (1 - body.landed * this.sleepiness(now)),
      ),
      beamBottom: job ? job.y + job.height * 1.04 - window.scrollY : body.y,
    };
  }

  /** Parked, the drone dozes off; a moving mouse makes it peek. */
  sleepiness(now) {
    return now - this.pointer.movedAt < ATTENTION_MS ? 0.45 : 0.985 + Math.sin(now * 0.0016) * 0.015;
  }

  /** 1 is open; the lids close for a moment every few seconds. */
  blink(now) {
    if (this.motion.matches) return 1;
    const phase = (now % 4600) / 220;
    return phase < 1 ? Math.abs(phase * 2 - 1) : 1;
  }
}

const startDrone = async () => {
  const canvas = document.querySelector('[data-drone]');
  const renderer = DroneRenderer.create(canvas);
  if (!renderer) return;
  canvas.addEventListener('webglcontextlost', () => { canvas.hidden = true; });
  await document.fonts.ready;
  new DronePilot(canvas, renderer).start();
};

startDrone();
