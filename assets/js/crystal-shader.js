import { SLAB_COUNT } from './cuts.js';

export const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * Exact ray tracing of a convex solid. A ray enters a facet, bounces inside on
 * total reflection, leaves again and finally hits the painted page behind it.
 */
export const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform sampler2D uPage;
uniform vec2 uViewport;   // CSS pixels
uniform vec2 uCenter;     // CSS pixels, y down
uniform float uRadius;    // CSS pixels per crystal unit
uniform float uExtent;    // half canvas size in crystal units
uniform float uCanvas;    // canvas size in device pixels
uniform vec4 uSlabs[${SLAB_COUNT}];

out vec4 outColor;

const float EYE = 5.5;
const float PAGE_Z = -1.5;
const float FAR = 1e5;
const int MAX_BOUNCES = 5;

// Five light bands that add up to white. Their order makes edges split into cyan and magenta.
const int BANDS = 5;
const float BAND_IOR[BANDS] = float[](1.385, 1.405, 1.425, 1.445, 1.465);
const vec3 BAND_COLOR[BANDS] = vec3[](
  vec3(0.00, 0.28, 0.26),
  vec3(0.08, 0.28, 0.18),
  vec3(0.22, 0.26, 0.12),
  vec3(0.34, 0.14, 0.20),
  vec3(0.36, 0.04, 0.24)
);
const vec3 ABSORPTION = vec3(0.10, 0.025, 0.035);

struct Hit { float near; float far; vec3 nearNormal; vec3 farNormal; };

Hit intersect(vec3 origin, vec3 direction) {
  Hit hit = Hit(-FAR, FAR, vec3(0.0), vec3(0.0));
  for (int i = 0; i < ${SLAB_COUNT}; i++) {
    vec3 n = uSlabs[i].xyz;
    float facing = dot(n, direction);
    float side = facing < 0.0 ? 1.0 : -1.0;
    float inverse = 1.0 / (abs(facing) + 1e-6);
    float offset = side * dot(n, origin);
    float near = (offset - uSlabs[i].w) * inverse;
    float far = (offset + uSlabs[i].w) * inverse;
    if (near > hit.near) { hit.near = near; hit.nearNormal = n * side; }
    if (far < hit.far) { hit.far = far; hit.farNormal = -n * side; }
  }
  return hit;
}

// Tilts the normal close to an edge, which reads as a polished bevel.
vec3 bevel(vec3 point, vec3 normal, out float edge) {
  float closest = FAR;
  vec3 neighbour = normal;
  for (int i = 0; i < ${SLAB_COUNT}; i++) {
    vec3 n = uSlabs[i].xyz;
    float projection = dot(n, point);
    vec3 outward = projection < 0.0 ? -n : n;
    if (dot(outward, normal) > 0.999) continue;
    float gap = uSlabs[i].w - abs(projection);
    if (gap < closest) { closest = gap; neighbour = outward; }
  }
  edge = 1.0 - smoothstep(0.0, 0.028, closest);
  return normalize(mix(normal, normalize(normal + neighbour), edge * 0.85));
}

// A small photo studio: soft key light above, magenta and mint side panels.
vec3 studio(vec3 d) {
  vec3 color = mix(vec3(0.10, 0.36, 0.33), vec3(0.90, 0.98, 0.96), smoothstep(-0.7, 0.8, d.y));
  float key = smoothstep(0.55, 0.75, dot(d, normalize(vec3(-0.4, 0.8, 0.5))));
  float strip = smoothstep(0.10, 0.04, abs(d.x - 0.62)) * step(-0.3, d.z);
  float magenta = smoothstep(0.35, 0.95, dot(d, normalize(vec3(0.9, -0.35, 0.25))));
  color = mix(color, vec3(0.95, 0.10, 0.52), magenta * 0.75);
  return color + key * 0.9 + strip * 0.45;
}

vec3 page(vec3 origin, vec3 direction) {
  vec3 point = origin + direction * ((PAGE_Z - origin.z) / direction.z);
  vec2 onScreen = point.xy * EYE / (EYE - PAGE_Z);
  vec2 pixel = uCenter + vec2(onScreen.x, -onScreen.y) * uRadius;
  return texture(uPage, clamp(pixel / uViewport, 0.001, 0.999)).rgb;
}

vec3 transmit(vec3 point, vec3 normal, vec3 view, float ior) {
  vec3 direction = refract(view, normal, 1.0 / ior);
  float travelled = 0.0;
  for (int i = 0; i < MAX_BOUNCES; i++) {
    Hit hit = intersect(point, direction);
    point += direction * hit.far;
    travelled += hit.far;
    vec3 leaving = refract(direction, -hit.farNormal, ior);
    if (dot(leaving, leaving) > 0.0) {
      direction = leaving;
      break;
    }
    direction = reflect(direction, -hit.farNormal);
    point -= hit.farNormal * 1e-4;
  }
  float towardsPage = smoothstep(0.08, 0.4, -direction.z);
  vec3 light = studio(direction);
  if (towardsPage > 0.0) light = mix(light, page(point, direction), towardsPage);
  return light * exp(-travelled * ABSORPTION);
}

void main() {
  vec2 position = (gl_FragCoord.xy / uCanvas * 2.0 - 1.0) * uExtent;
  vec3 eye = vec3(0.0, 0.0, EYE);
  vec3 view = normalize(vec3(position, 0.0) - eye);
  Hit hit = intersect(eye, view);

  float depth = hit.far - hit.near;
  // The cap keeps creases of the distance field outside the solid from showing up as lines.
  float coverage = clamp(depth / clamp(fwidth(depth), 1e-4, 0.06) + 0.5, 0.0, 1.0);

  float fromShadow = length((position - vec2(0.10, -0.24)) * vec2(1.0, 1.1));
  float shadow = 0.26 * (1.0 - smoothstep(0.35, 1.25, fromShadow));
  vec4 color = vec4(vec3(0.01, 0.13, 0.12) * shadow, shadow);

  if (coverage > 0.0) {
    vec3 point = eye + view * hit.near;
    float edge;
    vec3 normal = bevel(point, hit.nearNormal, edge);

    vec3 glass = vec3(0.0);
    for (int i = 0; i < BANDS; i++) {
      glass += transmit(point, normal, view, BAND_IOR[i]) * BAND_COLOR[i];
    }

    float grazing = 1.0 - max(dot(-view, normal), 0.0);
    float fresnel = 0.05 + 0.95 * pow(grazing, 4.0);
    glass = mix(glass, studio(reflect(view, normal)), min(fresnel + edge * 0.18, 0.9));

    color = mix(color, vec4(clamp(glass, 0.0, 1.0), 1.0), coverage);
  }
  outColor = color;
}`;
