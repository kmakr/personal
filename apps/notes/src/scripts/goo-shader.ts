// The goo as a shader. Rounds of goo melt into one body; the body is lit like
// a wet drop, and the light is written in characters, denser where it is
// brighter. Loose characters fringe its edge. A flood, for moving between
// pages, is one more round that fills the window and then opens from the middle.

// The most rounds of goo, and lines of text, the shader takes at once.
export const ROUNDS = 44;
export const LINES = 40;
// Characters from empty to full.
export const RAMP = ' .:-;=+x?X0S8#@';

export const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2. - 1., 0, 1);
}`;

export const FRAGMENT = `#version 300 es
precision highp float;
out vec4 color;
uniform sampler2D glyphs;
uniform vec3 rounds[${ROUNDS}];
uniform vec4 lines[${LINES}];
uniform int lineCount, roundCount;
uniform vec3 tint, ink, paper, body, flood;
uniform float height, time, ratio, hole, tinted, beat;
// How far the goo has become a creature, 0 to 1, and the ground it stands on.
uniform float form, soil;

const float COUNT = ${RAMP.length}.;
const vec2 CELL = vec2(5., 8.);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// The nearer of two distances, melted together where they are close.
float melt(float a, float b, float k) {
  float x = max(k - abs(a - b), 0.) / k;
  return min(a, b) - x * x * k * .25;
}

// How far a point is from the goo's edge; below zero is inside.
float edge(vec2 p) {
  float s = 1e4;
  for (int i = 0; i < ${ROUNDS}; i++) {
    if (i >= roundCount) break;
    float r = rounds[i].z;
    // A creature's small parts melt less, so ears and legs keep their shape.
    if (r > .5) s = melt(s, length(p - rounds[i].xy) - r, mix(30., clamp(r * 1.05, 3., 13.), form));
  }
  // The ground hides the creature's underside, but not a flood.
  s = max(s, p.y - soil);
  if (flood.z > 0.) {
    vec2 q = p - flood.xy;
    float a = atan(q.y, q.x);
    float l = length(q) + sin(a * 5. + time * 2.) * 12. + sin(a * 9. - time * 3.) * 7.;
    float f = l - flood.z;
    if (hole > 0.) f = max(f, hole - l);
    s = melt(s, f, 34.);
  }
  return s;
}

float glyph(float value, vec2 f) {
  float i = floor(clamp(value, 0., .99) * COUNT);
  return i < 1. ? 0. : texture(glyphs, vec2((i + f.x) / COUNT, f.y)).a;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, height * ratio - gl_FragCoord.y) / ratio;
  vec2 id = floor(p / CELL), f = fract(p / CELL), c = (id + .5) * CELL;
  float s = edge(c), fringe = mix(26., 11., form);
  if (s > fringe) {
    color = vec4(0);
    return;
  }
  // No characters behind a line of text, so its words stay readable.
  float quiet = 1.;
  for (int i = 0; i < lineCount; i++) {
    vec4 q = lines[i];
    if (c.x > q.x - 5. && c.x < q.z + 5. && c.y > q.y - 1. && c.y < q.w + 1.) quiet = 0.;
  }
  float k = hash(id);
  float wave = sin(c.x * .045 + sin(c.y * .05 + time * .9) * 1.5 - time * 2.3 + k * .9);

  if (s > 0.) {
    float v = 1. - s / fringe;
    float m = glyph(v * v * .62 + wave * .12 - .1 - k * .18, f) * .9 * quiet;
    color = vec4(mix(ink, mix(ink, tint, .72), tinted) * m, m);
    return;
  }

  vec2 e = vec2(3., 0.);
  vec2 slope = vec2(edge(c + e.xy) - edge(c - e.xy), edge(c + e.yx) - edge(c - e.yx)) / 6.;
  float depth = clamp(-s / 24., 0., 1.), r = 1. - depth;
  vec3 normal = normalize(vec3(slope * r * r * 1.5, .28 + depth));
  float light = max(dot(normal, normalize(vec3(-.55, -.7, .6))), 0.);
  float shine = pow(light, 9.);
  float rim = pow(r, 3.) * max(dot(slope, normalize(vec2(.6, .8))), 0.);
  float v = .05 + light * light * .42 + shine * .55 + rim * .5 + wave * .13 * (.5 + depth) + beat * .15;
  if (flood.z > 0. && depth > .95) {
    v = .2 + .24 * sin(length(c - flood.xy) * .022 - time * 7. + k * .8)
      + .14 * sin(c.x * .02 + c.y * .013 + time * 2.);
  }
  v = clamp(v, 0., .99);
  vec3 lit = mix(paper, mix(tint, paper, shine * .6), tinted) * (.6 + .4 * smoothstep(0., .5, v));
  lit = mix(body, lit, .45 + .55 * smoothstep(.05, .42, v));
  vec3 dark = mix(body, body * .75 + tint * .12, tinted * .6);
  color = vec4(mix(dark, lit, glyph(v, f) * quiet), 1.);
}`;
