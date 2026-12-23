import { ORB_RADIUS, ROTOR_RADIUS } from './drone-geometry.js';

/** A small photo studio: soft key light above, magenta and mint side panels. */
const STUDIO = `
vec3 studio(vec3 d) {
  vec3 color = mix(vec3(0.06, 0.24, 0.22), vec3(0.88, 0.98, 0.95), smoothstep(-0.6, 0.85, d.y));
  float key = smoothstep(0.55, 0.78, dot(d, normalize(vec3(-0.4, 0.8, 0.5))));
  float strip = smoothstep(0.10, 0.04, abs(d.x - 0.62)) * step(-0.3, d.z);
  float magenta = smoothstep(0.35, 0.95, dot(d, normalize(vec3(0.9, -0.35, 0.25))));
  color = mix(color, vec3(0.95, 0.10, 0.52), magenta * 0.7);
  return color + key * 0.9 + strip * 0.45;
}`;

const EYE = 'const float EYE = 6.0;';

export const MESH_VERTEX = `#version 300 es
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec2 aSurface;
uniform mat4 uModel;
uniform vec2 uViewport;  // CSS pixels
uniform vec2 uCenter;    // CSS pixels, y down
uniform float uScale;    // CSS pixels per model unit
out vec3 vWorld;
out vec3 vNormal;
out vec3 vLocal;
out vec3 vColor;
out vec2 vSurface;
${EYE}
void main() {
  vec4 world = uModel * vec4(aPosition, 1.0);
  vec2 offset = world.xy * EYE / (EYE - world.z) * uScale;
  vec2 pixel = uCenter + vec2(offset.x, -offset.y);
  vec2 clip = pixel / uViewport * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, -world.z / 4.0, 1.0);
  vWorld = world.xyz;
  vNormal = mat3(uModel) * aNormal;
  vLocal = aPosition;
  vColor = aColor;
  vSurface = aSurface;
}`;

export const HULL_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vLocal;
in vec3 vColor;
in vec2 vSurface;
uniform vec3 uBounce;  // colour of the page section behind the drone
uniform float uPower;  // 0 parked, 1 flying
uniform float uJoy;    // 0 calm, 1 happy
uniform float uTime;   // seconds
out vec4 outColor;
${EYE}
${STUDIO}
void main() {
  vec3 view = normalize(vWorld - vec3(0.0, 0.0, EYE));
  vec3 normal = normalize(vNormal);
  if (dot(normal, view) > 0.0) normal = -normal;
  float gloss = vSurface.x;
  float key = max(dot(normal, normalize(vec3(-0.45, 0.8, 0.55))), 0.0);
  float below = max(-normal.y * 0.6 + 0.4, 0.0);
  // Fine brushed grain and a soft falloff keep the flat facets from looking like plastic.
  float falloff = 0.86 + 0.14 * smoothstep(-0.9, 0.7, vLocal.y);
  float grain = 0.985 + 0.03 * fract(sin(dot(floor(vLocal.xy * vec2(24.0, 420.0)), vec2(12.99, 78.23))) * 43758.5);
  vec3 color = vColor * (0.36 + 0.78 * key) * falloff * grain;
  color += vColor * uBounce * below * 0.5;
  float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(-view, normal), 0.0), 5.0);
  // Curving the normal slightly lets reflections run across a facet as a gradient.
  vec3 curved = normalize(normal + vWorld * 0.28);
  color += studio(reflect(view, curved)) * gloss * (fresnel * 0.7 + 0.13);
  float glow = vSurface.y * mix(0.45, 1.0, uPower);
  if (vSurface.y > 3.5) {
    glow = 0.12 + 0.88 * uJoy;
    color *= 0.35;
  } else if (vSurface.y > 1.5) {
    float rhythm = fract(vSurface.y * 7.3);
    glow = 0.15 + 0.85 * step(0.1, sin(uTime * (2.1 + rhythm * 4.0) + rhythm * 40.0));
  }
  color = mix(color, vColor * 1.15, glow);
  outColor = vec4(min(color, 1.0), 1.0);
}`;

/** Motion blur: faint streaks that turn with the rotor. */
export const DISC_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vLocal;
uniform float uPower;
out vec4 outColor;
void main() {
  float radius = length(vLocal.xz) / ${ROTOR_RADIUS.toFixed(3)};
  float angle = atan(vLocal.z, vLocal.x);
  float streak = 0.5 + 0.5 * sin(angle * 3.0 + radius * 1.6);
  float alpha = (0.22 + 0.42 * streak * streak) * smoothstep(0.1, 0.5, radius) * uPower;
  outColor = vec4(vec3(0.72, 0.92, 0.86) * alpha, alpha);
}`;

/** The eye: a glass ball that magnifies the painted page behind it, with a glowing iris. */
export const ORB_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
uniform sampler2D uPage;
uniform vec2 uViewport;
uniform vec2 uCenter;
uniform float uScale;
uniform vec3 uGaze;
uniform float uPower;
uniform float uFocus;  // 0 relaxed, 1 scanning
uniform float uJoy;
out vec4 outColor;
${EYE}
${STUDIO}
const float RADIUS = ${ORB_RADIUS.toFixed(3)};
const float PAGE_Z = -0.85;
// Five light bands that add up to white; edges split into cyan and magenta.
const int BANDS = 5;
const float BAND_IOR[BANDS] = float[](1.150, 1.166, 1.182, 1.198, 1.214);
const vec3 BAND_COLOR[BANDS] = vec3[](
  vec3(0.00, 0.28, 0.26),
  vec3(0.08, 0.28, 0.18),
  vec3(0.22, 0.26, 0.12),
  vec3(0.34, 0.14, 0.20),
  vec3(0.36, 0.04, 0.24)
);

vec3 throughGlass(vec3 view, vec3 normal, float ior) {
  vec3 inside = refract(view, normal, 1.0 / ior);
  float chord = 2.0 * RADIUS * dot(-normal, inside);
  vec3 leave = vWorld + inside * chord;
  vec3 back = normalize(normal * RADIUS + inside * chord);
  vec3 outside = refract(inside, -back, ior);
  if (outside.z > -0.05) return studio(inside);
  vec3 hit = leave + outside * ((PAGE_Z - leave.z) / outside.z);
  vec2 onScreen = hit.xy * EYE / (EYE - PAGE_Z);
  vec2 pixel = uCenter + vec2(onScreen.x, -onScreen.y) * uScale;
  return texture(uPage, clamp(pixel / uViewport, 0.001, 0.999)).rgb;
}

void main() {
  vec3 view = normalize(vWorld - vec3(0.0, 0.0, EYE));
  vec3 normal = normalize(vNormal);
  vec3 color = vec3(0.0);
  for (int i = 0; i < BANDS; i++) color += throughGlass(view, normal, BAND_IOR[i]) * BAND_COLOR[i];
  float facing = max(dot(-view, normal), 0.0);
  color *= mix(vec3(0.30, 0.52, 0.48), vec3(0.95, 1.0, 0.98), smoothstep(0.0, 0.75, facing));

  // Big anime eye: a dark pupil in a glowing ring with two catchlights.
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), uGaze));
  vec3 up = cross(uGaze, side);
  float spread = acos(clamp(dot(normal, uGaze), -1.0, 1.0));
  float soft = fwidth(spread) * 1.2;
  float pupilRadius = mix(0.40, 0.24, uFocus) + 0.05 * uJoy;
  float ringRadius = pupilRadius + 0.075;
  float pupil = 1.0 - smoothstep(pupilRadius, pupilRadius + soft, spread);
  float ring = 1.0 - smoothstep(0.045, 0.045 + soft, abs(spread - ringRadius));
  float halo = exp(-abs(spread - ringRadius) * 10.0) * 0.4;
  vec3 light = vec3(1.0, 0.10, 0.52);
  float glow = mix(0.4, 1.0, uPower);
  // The lower half of the pupil glows softly, which gives the eye its depth.
  vec2 inPupil = vec2(dot(normal, side), dot(normal, up)) / sin(pupilRadius);
  vec3 depth = mix(vec3(0.01, 0.09, 0.085), vec3(0.45, 0.04, 0.27), smoothstep(0.1, -1.0, inPupil.y));
  color = mix(color, light, halo * glow);
  color = mix(color, depth, pupil * 0.93);
  color = mix(color, light, ring * glow);
  float sparkle = 1.0 - smoothstep(0.27, 0.27 + soft * 3.0, length(inPupil - vec2(-0.36, 0.42)));
  sparkle = max(sparkle, 1.0 - smoothstep(0.13, 0.13 + soft * 3.0, length(inPupil - vec2(0.38, -0.36))));

  float fresnel = 0.04 + 0.96 * pow(1.0 - facing, 4.0);
  vec3 reflected = reflect(view, normal);
  color = mix(color, studio(reflected), min(fresnel, 0.85));
  color = mix(color, vec3(1.0), sparkle);
  outColor = vec4(min(color, 1.0), 1.0);
}`;

/** Flat overlays given by four corners: the soft shadow and the scan beam. */
export const OVERLAY_VERTEX = `#version 300 es
uniform vec2 uCorners[4];
uniform vec2 uViewport;
out vec2 vUv;
void main() {
  int index = gl_VertexID;
  vUv = vec2(index & 1, index >> 1);
  vec2 clip = uCorners[index] / uViewport * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const SHADOW_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform float uStrength;
out vec4 outColor;
void main() {
  float alpha = uStrength * pow(max(1.0 - length(vUv * 2.0 - 1.0), 0.0), 1.6);
  outColor = vec4(vec3(0.01, 0.12, 0.11) * alpha, alpha);
}`;

export const BEAM_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
uniform float uStrength;
out vec4 outColor;
void main() {
  float line = smoothstep(0.955, 0.975, vUv.y);
  float alpha = uStrength * max(mix(0.80, 0.34, vUv.y), line);
  outColor = vec4(mix(vec3(1.0, 0.36, 0.68), vec3(1.0, 0.85, 0.93), line) * alpha, alpha);
}`;
