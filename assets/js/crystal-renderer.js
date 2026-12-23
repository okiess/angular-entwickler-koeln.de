import { FRAGMENT_SHADER, VERTEX_SHADER } from './crystal-shader.js';

/** Half canvas size in crystal units; leaves room for the shadow around the solid. */
const EXTENT = 1.5;
const UNIFORMS = ['uPage', 'uViewport', 'uCenter', 'uRadius', 'uExtent', 'uCanvas', 'uSlabs'];

export class CrystalRenderer {
  /** Returns null when WebGL2 is unavailable; the page works without the crystal. */
  static create(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false });
    return gl ? new CrystalRenderer(canvas, gl) : null;
  }

  constructor(canvas, gl) {
    this.canvas = canvas;
    this.gl = gl;
    this.program = this.createProgram();
    this.uniforms = Object.fromEntries(
      UNIFORMS.map((name) => [name, gl.getUniformLocation(this.program, name)]),
    );
    gl.useProgram(this.program);
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [parameter, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) {
      gl.texParameteri(gl.TEXTURE_2D, parameter, value);
    }
    gl.uniform1i(this.uniforms.uPage, 0);
    gl.uniform1f(this.uniforms.uExtent, EXTENT);
  }

  createProgram() {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX_SHADER],
      [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
      throw new Error(`Crystal shader failed: ${gl.getProgramInfoLog(program)} ${logs.join(' ')}`);
    }
    return program;
  }

  /** `maxDiameter` is the largest size the crystal reaches, in CSS pixels. */
  resize(maxDiameter, pixelRatio) {
    this.cssSize = Math.ceil(maxDiameter * EXTENT);
    this.canvas.style.width = `${this.cssSize}px`;
    this.canvas.style.height = `${this.cssSize}px`;
    this.setPixelRatio(pixelRatio);
  }

  setPixelRatio(pixelRatio) {
    this.pixelRatio = pixelRatio;
    this.canvas.width = this.canvas.height = Math.round(this.cssSize * pixelRatio);
  }

  uploadPage(source) {
    const { gl } = this;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source);
  }

  render({ x, y, size, slabs, viewportWidth, viewportHeight }) {
    const { gl, uniforms } = this;
    const radius = size / 2;
    // Only the pixels around the crystal are shaded, so small sizes stay cheap.
    const drawn = Math.min(this.canvas.width, Math.ceil(size * EXTENT * this.pixelRatio));
    const half = drawn / this.pixelRatio / 2;
    this.canvas.style.transform =
      `translate3d(${x - half}px, ${y - this.cssSize + half}px, 0)`;

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (drawn < 2) return;
    gl.viewport(0, 0, drawn, drawn);
    gl.uniform1f(uniforms.uCanvas, drawn);
    gl.uniform2f(uniforms.uViewport, viewportWidth, viewportHeight);
    gl.uniform2f(uniforms.uCenter, x, y);
    gl.uniform1f(uniforms.uRadius, radius);
    gl.uniform4fv(uniforms.uSlabs, slabs);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
