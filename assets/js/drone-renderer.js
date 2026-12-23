import {
  ANTENNA_BASE, DRONE_WIDTH, ROTOR_HUBS, VERTEX_SIZE,
  buildAntenna, buildHull, buildLid, buildOrb, buildRotor, buildRotorDisc,
} from './drone-geometry.js';
import {
  BEAM_FRAGMENT, DISC_FRAGMENT, HULL_FRAGMENT, MESH_VERTEX, ORB_FRAGMENT, OVERLAY_VERTEX,
  SHADOW_FRAGMENT,
} from './drone-shaders.js';
import { lerp, multiply, rotationX, rotationY, rotationZ, translation } from './math.js';

const FLOAT_BYTES = 4;
const ATTRIBUTE_SIZES = [3, 3, 3, 2];
/** Upper limit for the drawing buffer, so 4K and 5K displays stay fluid. */
const MAX_PIXELS = 5_000_000;
const REST_PITCH = 0.36;
/** Lid positions as angles above (upper lid) or below (lower lid) the middle of the eye. */
const LID_OPEN = 1.06;
const LID_CLOSED = -0.3;
const LOWER_LID_OPEN = 0.95;
const LOWER_LID_CLOSED = 0.3;
/** Above the middle of the eye the raised lower lid forms the arc of a manga smile. */
const LOWER_LID_SMILE = -0.5;

export class DroneRenderer {
  /** Returns null when WebGL2 is unavailable; the page works without the drone. */
  static create(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, depth: true });
    return gl ? new DroneRenderer(canvas, gl) : null;
  }

  constructor(canvas, gl) {
    this.canvas = canvas;
    this.gl = gl;
    this.quality = 1;
    this.programs = {
      hull: this.createProgram(MESH_VERTEX, HULL_FRAGMENT),
      disc: this.createProgram(MESH_VERTEX, DISC_FRAGMENT),
      orb: this.createProgram(MESH_VERTEX, ORB_FRAGMENT),
      shadow: this.createProgram(OVERLAY_VERTEX, SHADOW_FRAGMENT),
      beam: this.createProgram(OVERLAY_VERTEX, BEAM_FRAGMENT),
    };
    this.meshes = {
      hull: this.createMesh(buildHull()),
      antenna: this.createMesh(buildAntenna()),
      lid: this.createMesh(buildLid()),
      rotor: this.createMesh(buildRotor()),
      disc: this.createMesh(buildRotorDisc()),
      orb: this.createMesh(buildOrb()),
    };
    this.overlay = gl.createVertexArray();
    this.createPageTexture();
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  createProgram(vertexSource, fragmentSource) {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertexSource],
      [gl.FRAGMENT_SHADER, fragmentSource],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
      throw new Error(`Drone shader failed: ${gl.getProgramInfoLog(program)} ${logs.join(' ')}`);
    }
    const uniforms = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const name = gl.getActiveUniform(program, i).name.replace('[0]', '');
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    return { program, uniforms };
  }

  createMesh(vertices) {
    const { gl } = this;
    const vertexArray = gl.createVertexArray();
    gl.bindVertexArray(vertexArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    let offset = 0;
    ATTRIBUTE_SIZES.forEach((size, location) => {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, VERTEX_SIZE * FLOAT_BYTES, offset);
      offset += size * FLOAT_BYTES;
    });
    return { vertexArray, count: vertices.length / VERTEX_SIZE };
  }

  createPageTexture() {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [parameter, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) {
      gl.texParameteri(gl.TEXTURE_2D, parameter, value);
    }
  }

  resize(width, height, pixelRatio) {
    this.width = width;
    this.height = height;
    this.pixelRatio = Math.min(pixelRatio, Math.sqrt(MAX_PIXELS / (width * height)));
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.applySize();
  }

  /** Returns false when the lowest useful quality is already reached. */
  reduceQuality() {
    if (this.quality <= 0.5) return false;
    this.quality *= 0.8;
    this.applySize();
    return true;
  }

  applySize() {
    const ratio = this.pixelRatio * this.quality;
    this.canvas.width = Math.round(this.width * ratio);
    this.canvas.height = Math.round(this.height * ratio);
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  uploadPage(source) {
    const { gl } = this;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
  }

  /** Draws all drones; later ones appear in front. */
  render(drones) {
    const { gl } = this;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const visible = drones.filter(({ size }) => size > 3);
    for (const drone of visible) {
      this.drawShadow(drone);
      if (drone.beam > 0.02) this.drawBeam(drone);
    }
    for (const drone of visible) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this.drawDrone(drone);
    }
  }

  drawOverlay({ program, uniforms }, corners, strength) {
    const { gl } = this;
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(program);
    gl.bindVertexArray(this.overlay);
    gl.uniform2fv(uniforms.uCorners, corners);
    gl.uniform2f(uniforms.uViewport, this.width, this.height);
    gl.uniform1f(uniforms.uStrength, strength);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** The higher the drone flies, the further its shadow falls. */
  drawShadow({ x, y, size, landed }) {
    const centerY = y + size * (0.34 - 0.03 * landed);
    const [halfWidth, halfHeight] = [size * 0.52, size * (0.2 - 0.08 * landed)];
    const [left, right] = [x - halfWidth, x + halfWidth];
    const [top, bottom] = [centerY - halfHeight, centerY + halfHeight];
    this.drawOverlay(this.programs.shadow, [left, top, right, top, left, bottom, right, bottom], 0.42);
  }

  drawBeam({ x, y, size, beam, beamBottom }) {
    const spread = size * 0.3;
    const start = size * 0.07;
    const corners = [x - start, y, x + start, y, x - spread, beamBottom, x + spread, beamBottom];
    this.drawOverlay(this.programs.beam, corners, beam * 0.8);
  }

  drawDrone(drone) {
    const { gl, meshes, programs } = this;
    gl.enable(gl.DEPTH_TEST);
    const [gazeX, gazeY] = drone.gaze;
    const base = multiply(
      rotationZ(drone.roll + drone.tilt),
      rotationX(REST_PITCH * (1 - drone.landed * 0.5) + drone.pitch - gazeY * 0.22),
      rotationY(gazeX * 0.55 + drone.spin),
    );
    const power = 1 - drone.landed;

    this.useProgram(programs.orb, drone, power);
    const gazeLength = Math.hypot(gazeX * 0.85, gazeY * 0.75, 1);
    gl.uniform3f(programs.orb.uniforms.uGaze,
      (gazeX * 0.85) / gazeLength, (gazeY * 0.75) / gazeLength, 1 / gazeLength);
    gl.uniform1f(programs.orb.uniforms.uFocus, drone.beam);
    gl.uniform1f(programs.orb.uniforms.uJoy, drone.joy);
    this.drawMesh(programs.orb, meshes.orb, base);

    this.useProgram(programs.hull, drone, power);
    gl.uniform3fv(programs.hull.uniforms.uBounce, drone.bounce);
    gl.uniform1f(programs.hull.uniforms.uJoy, drone.joy);
    gl.uniform1f(programs.hull.uniforms.uTime, drone.time);
    this.drawMesh(programs.hull, meshes.hull, base);
    const lift = lerp(LID_CLOSED, LID_OPEN, drone.openness) + gazeY * 0.12;
    this.drawMesh(programs.hull, meshes.lid, multiply(base, rotationX(-lift)));
    const relaxed = lerp(LOWER_LID_CLOSED, LOWER_LID_OPEN, drone.openness);
    const smile = lerp(relaxed, LOWER_LID_SMILE, drone.joy);
    this.drawMesh(programs.hull, meshes.lid, multiply(base, rotationZ(Math.PI), rotationX(-smile)));
    this.drawMesh(programs.hull, meshes.antenna, multiply(
      base, translation(...ANTENNA_BASE), rotationZ(drone.antenna), rotationX(drone.pitch * 1.5),
    ));

    const hubs = ROTOR_HUBS.map((hub, index) => {
      const direction = index % 3 === 0 ? 1 : -1;
      return multiply(base, translation(...hub), rotationY(drone.rotor * direction));
    });
    for (const hub of hubs) this.drawMesh(programs.hull, meshes.rotor, hub);

    this.useProgram(programs.disc, drone, power);
    gl.depthMask(false);
    for (const hub of hubs) this.drawMesh(programs.disc, meshes.disc, hub);
    gl.depthMask(true);
  }

  useProgram({ program, uniforms }, { x, y, size }, power) {
    const { gl } = this;
    gl.useProgram(program);
    gl.uniform2f(uniforms.uViewport, this.width, this.height);
    gl.uniform2f(uniforms.uCenter, x, y);
    gl.uniform1f(uniforms.uScale, size / DRONE_WIDTH);
    gl.uniform1f(uniforms.uPower, power);
  }

  drawMesh({ uniforms }, { vertexArray, count }, model) {
    const { gl } = this;
    gl.uniformMatrix4fv(uniforms.uModel, false, model);
    gl.bindVertexArray(vertexArray);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }
}
