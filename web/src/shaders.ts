import { MOST_RINGS } from './form.ts'

export const silkVertex = /* glsl */ `
precision highp float;
in vec2 corner;                 /* x along the strand 0..1, y side -1..1 */
in vec4 strand;                 /* ring, petal, across -1..1, random */
uniform float uTime, uGrow;
uniform vec4 uRing[${MOST_RINGS}];   /* reach, offset, base angle, tip angle */
uniform vec4 uPart[${MOST_RINGS}];   /* stamen?, count, width, phase */
uniform float uLight[${MOST_RINGS}];
uniform vec3 uRoot[${MOST_RINGS}], uHeart[${MOST_RINGS}], uTip[${MOST_RINGS}];
uniform float uPoint, uFray, uSweep, uWave, uUneven, uPleats, uColour;
uniform vec4 uPen;              /* angle, swell, how much the flower is listening, whole-flower swell */
uniform vec3 uBreeze;           /* a hand passing over: its angle, how much it stirs, and seconds of flutter */
uniform vec2 uViewport;
uniform float uWidth, uVeil, uFocalDepth, uGain;
out vec3 vColour;
out float vSide;

const float PI = 3.14159265;
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float furled;                   /* 1 in the closed bud, 0 once the ring has opened */
float stirred;                  /* how much the breeze moves this petal */

/* Neighbours are never quite in step. */
float own_(float petal, float phase) { return 6.28 * hash(petal * 3.7 + phase * 1.3); }

vec3 silk(float u, int ring, float lift) {
  vec4 form = uRing[ring], part = uPart[ring];
  bool stamen = part.x > 0.5;
  float phase = part.w, s = strand.z;
  float lean = strand.w < 0.42 ? -1.0 : 1.0;
  float slow = uTime * 0.16 + phase;

  /* The strands of a petal are pleated, and where a pleat turns over they crowd into a bright crease. */
  float turn = uPleats * PI * s + slow + u * 2.6;
  float x = s + 1.05 * sin(turn) / (uPleats * PI) * 1.25;
  x += 0.18 * sin(s * 2.1 - slow * 1.3 + u * 3.7);

  /* Breath: strands gather into a handful of threads, parting at the tip first and then further and further down. */
  float threads = clamp(floor(46.0 / part.y), 3.0, 11.0);
  float slot = (s * 0.5 + 0.5) * threads, which = min(floor(slot), threads - 1.0);
  float gathered = (which + 0.5) / threads * 2.0 - 1.0;
  float apart = sqrt(uFray) * smoothstep(mix(0.95, 0.08, uFray), mix(1.25, 0.58, uFray), u);
  float strayed = gathered + (fract(slot) - 0.5) * mix(0.60, 0.05, smoothstep(0.35, 0.95, u)) / threads;
  x = mix(x, strayed * 1.12, apart);
  float own = hash(which * 7.3 + strand.y * 3.1 + phase);

  /* Tone: dark voices have broad round petals, bright ones come to a point. */
  float round_ = 1.24 * pow(u, 0.95) * sqrt(max(0.0, 1.0 - pow(u, 5.0) * 0.99));
  float sharp = 1.15 * pow(max(0.0, sin(PI * pow(u, 0.70))), 1.35) * (1.0 - 0.4 * u);
  float outline = mix(round_, sharp, uPoint);
  float dome = mix(0.52, 0.02, uPoint * uPoint) * x * x;
  /* Threads do not close up at the tip as a petal does; they spread. */
  outline = mix(outline, 0.30 + 0.62 * u, apart * 0.85);
  dome = mix(dome, 0.05 + 0.24 * own, apart);
  if (stamen) {                 /* a filament with a bright grain at the end */
    x = s;
    float grain = (u - 0.93) / 0.07;
    outline = 0.10 + 0.9 * sqrt(max(0.0, 1.0 - grain * grain));
    dome = 0.0;
  }

  float sector = PI / part.y;
  float angle = strand.y * 2.0 * sector + form.y + lean * x * part.z * sector * outline;
  /* Pace: quick talkers are swept round like a pinwheel, the same way the line runs. */
  angle -= uSweep * pow(u, 1.5);
  /* Melody: the edges ripple and the petals lose their even lengths. */
  float edge = stamen ? 0.0 : x * abs(x) * u * (1.0 - 0.6 * u);
  float ripple = sin(u * 13.0 + phase + slow * 1.5);
  angle += uWave * edge * lean * 0.60 * min(part.z, 1.0) * sector * ripple;
  dome += stamen ? 0.0 : uUneven * hash(strand.y * 5.7 + phase * 1.9);

  /* A petal on its way in or out grows from nothing beside the last. */
  float arriving = clamp(part.y - strand.y, 0.0, 1.0);

  float reach = form.x * (1.0 - dome * u * u) * (1.0 + 0.07 * lift) * mix(1.0, 0.72, furled) * (0.2 + 0.8 * arriving);

  /* Every part is an arc, leaving the centre at one angle and ending at another: that alone makes a trumpet, a bowl or a star. */
  float from = mix(form.z + 0.12 * lift - 0.10 * uPen.w, 1.02, furled);
  float to = mix(form.w + 0.5 * apart * (own - 0.5) + 0.36 * lift - 0.22 * uPen.w, 1.62, furled);
  float bend = to - from;
  bend = abs(bend) < 0.01 ? 0.01 : bend;
  float here = from + bend * u;
  float level = 0.03 * form.x + reach * (sin(here) - sin(from)) / bend;
  float z = reach * (cos(from) - cos(here)) / bend;
  z += (0.02 + 0.16 * uWave) * form.x * abs(edge) * 1.6 * ripple * (1.0 - furled) * (1.0 - apart);
  angle += 0.006 * u * u * sin(4.0 * u + 3.0 * x - uTime * 0.4);
  /* A ruffle runs out along the petal and is widest at its free end. */
  float run = 5.5 * u + 1.4 * x - uBreeze.z * 3.4 + own_(strand.y, phase);
  angle += stirred * 0.15 * u * u * sin(run);
  z += stirred * 0.13 * form.x * u * u * cos(run * 0.9);
  return vec3(cos(angle) * level, sin(angle) * level, z);
}

/* Only the petals beside the pen answer. Those it has just passed settle more slowly. */
float awayFrom(float angle, int ring) {
  float petal = strand.y * 2.0 * PI / uPart[ring].y + uRing[ring].y - uSweep * 0.7;
  return mod(petal - angle + PI, 2.0 * PI) - PI;
}
float nearPen(int ring) {
  float away = awayFrom(uPen.x, ring);
  float reach = max(0.28, PI / uPart[ring].y) * (away > 0.0 ? 1.7 : 0.8);
  return exp(-away * away / (reach * reach));
}

void main() {
  int ring = int(strand.x);
  float u = corner.x, depth = float(ring) / ${MOST_RINGS}.0;
  float growth = clamp(uGrow * 3.2 - 0.1 * (1.0 - depth), 0.0, 1.0);
  furled = 1.0 - smoothstep(0.34, 0.9, uGrow - depth * 0.1);
  float near = nearPen(ring) * uPen.z;
  float beside = awayFrom(uBreeze.x, ring);
  stirred = uBreeze.y * (0.35 + 0.65 * exp(-beside * beside / 0.8));
  float lift = near * uPen.y + stirred * (0.5 + 0.45 * sin(uBreeze.z * 2.1 + own_(strand.y, uPart[ring].w)));

  float du = u > 0.985 ? -0.012 : 0.012;
  vec3 here = silk(u, ring, lift);
  vec4 viewHere = modelViewMatrix * vec4(here, 1.0);
  vec4 viewNext = modelViewMatrix * vec4(silk(u + du, ring, lift), 1.0);
  vec4 clipHere = projectionMatrix * viewHere;
  vec4 clipNext = projectionMatrix * viewNext;
  vec2 along = (clipNext.xy / clipNext.w - clipHere.xy / clipHere.w) * uViewport;
  along = length(along) > 1e-5 ? normalize(along) : vec2(1.0, 0.0);

  /* Out-of-focus strands widen and dim a little, keeping their total light. Never because of the voice: no voice is blurry. */
  float blur = abs(-viewHere.z - uFocalDepth) * 0.8;
  float width = uWidth * (1.0 + blur * (1.0 - uVeil));
  clipHere.xy += vec2(-along.y, along.x) * corner.y * width / uViewport * clipHere.w;
  gl_Position = clipHere;
  vSide = corner.y;

  /* Silk sheen: threads catch light when they run across it. */
  vec3 tangent = normalize(viewNext.xyz - viewHere.xyz);
  float across = dot(tangent, normalize(vec3(0.35, 0.75, 0.55)));
  float sheen = pow(max(0.0, 1.0 - across * across), 9.0) * 1.6;

  /* A sheet seen edge-on would pile all its threads into one hard line. */
  float around = atan(here.y, here.x);
  vec3 sideways = normalize((modelViewMatrix * vec4(-sin(around), cos(around), 0.0, 0.0)).xyz);
  float facing = abs(dot(normalize(cross(tangent, sideways)), normalize(viewHere.xyz)));
  float edgeOn = mix(0.12, 1.0, smoothstep(0.0, 0.5, facing));

  /* A few bright threads among many fine ones. */
  float thread = mix(smoothstep(0.70, 0.76, strand.w) * 3.6, 1.0, max(uVeil, 0.45));
  vec3 colour = u < 0.45 ? mix(uRoot[ring], uHeart[ring], u / 0.45) : mix(uHeart[ring], uTip[ring], (u - 0.45) / 0.55);
  colour = mix(vec3(dot(colour, vec3(0.3, 0.5, 0.2))) * vec3(0.9, 0.95, 1.1), colour, uColour);
  float light = (0.34 + 1.15 * sheen) * (0.86 + 0.28 * strand.w) * thread;
  light *= mix(1.0, 0.62, uPen.z) + near * (0.15 + 1.1 * uPen.y) + 0.3 * stirred;

  /* Threads converge on the centre, so each one dims there to keep the density of light even. */
  float fade = (0.06 + 0.94 * smoothstep(0.0, 0.75, u)) * smoothstep(0.0, 0.10, u) * (1.0 - mix(0.25, 0.75, uPoint) * smoothstep(0.80, 1.0, u));
  if (uPart[ring].x > 0.5) fade = smoothstep(0.0, 0.1, u) * (0.45 + 2.4 * smoothstep(0.86, 0.9, u));
  else fade *= 1.0 + 2.6 * uFray * uFray * uFray * smoothstep(0.90, 0.97, u); /* seed-bright tips */
  fade *= uLight[ring] * clamp(uPart[ring].y - strand.y, 0.0, 1.0);
  fade *= smoothstep(growth * 1.12, growth * 1.12 - 0.12, u);
  vColour = colour * light * fade * edgeOn * uGain * uWidth / width;
}`

export const silkFragment = /* glsl */ `
precision highp float;
in vec3 vColour;
in float vSide;
out vec4 outColour;
void main() {
  float edge = 1.0 - vSide * vSide;
  outColour = vec4(vColour * edge * edge, 1.0);
}`

/** The ribbon a voice draws. Lies flat to the viewer however the flower is turned, so it can always be followed. */
export const lineVertex = /* glsl */ `
precision highp float;
in vec2 when;                   /* seconds, side */
in vec4 place, speed;            /* at each of the four fastenings */
in float open;
in vec2 strand;                 /* across the ribbon -1..1, random */
uniform float uCentre, uLap, uDrawn, uTwist, uHair, uPinch;
uniform vec2 uArc;
out vec3 vInk;                  /* seconds, how open, sheen */
out vec2 vThread;               /* side, across */

const float HOME = 1.3, REACH = 0.19;

/* Threads between two fastenings follow a mixture of both. */
float between(vec4 four, float at) {
  float i = clamp(at, 0.0, 2.9999), f = fract(i);
  f = f * f * (3.0 - 2.0 * f);
  return i < 1.0 ? mix(four.x, four.y, f) : i < 2.0 ? mix(four.y, four.z, f) : mix(four.z, four.w, f);
}

void main() {
  float s = strand.x, away = uDrawn - when.x;
  /* Every thread runs through the eye of the pen, and the ribbon opens out again behind it. */
  float eye = uPinch * exp(-away * away / (away > 0.0 ? 0.11 : 0.02));
  float at = mix((s * 0.5 + 0.5) * 3.0, 0.6, eye);

  /* The ribbon turns slowly over along its length, so it narrows to an edge and widens again. */
  float phase = when.x * uTwist;
  float turn = cos(phase), wide = mix(0.003, 0.105, open) * (1.0 - 0.94 * eye);
  float offset = wide * (s * (0.30 + 0.70 * turn) + 0.16 * sin(phase * 2.0 + s * 3.0));

  float angle = uArc.x - uArc.y * when.x / uLap, r = HOME + REACH * between(place, at) + offset;
  vec2 outward = vec2(cos(angle), sin(angle)), onward = vec2(sin(angle), -cos(angle));
  vec2 along = normalize(outward * REACH * between(speed, at) + onward * r * uArc.y / uLap);
  float thick = uHair * (0.8 + 0.8 * strand.y) * (1.0 + 0.7 * open);
  vec2 point = outward * r + vec2(-along.y, along.x) * when.y * thick;
  gl_Position = projectionMatrix * vec4(point, -uCentre, 1.0);
  vInk = vec3(when.x, open, 0.55 + 0.45 * abs(sin(phase + s * 1.2)));
  vThread = vec2(when.y, s);
}`

export const lineFragment = /* glsl */ `
precision highp float;
in vec3 vInk;
in vec2 vThread;
uniform float uDrawn, uLap, uShow, uAhead, uColour;
uniform vec3 uGlow, uEdge;
out vec4 outColour;
void main() {
  float body = 1.0 - vThread.x * vThread.x;
  float away = uDrawn - vInk.x, drawn = smoothstep(-0.02, 0.02, away);
  float warm = exp(-max(0.0, away) * 1.1), hot = exp(-max(0.0, away) * 9.0);
  float light = mix(uAhead, 0.52 + 0.55 * warm + 2.4 * hot, drawn);
  /* Gathered threads lie on top of each other, so each gives less and the hair stays as fine as it looks. */
  light *= mix(0.085, 1.0, smoothstep(0.0, 0.55, vInk.y)) * vInk.z * (1.0 - 0.45 * vThread.y * vThread.y);
  /* Coming full circle, the glint runs on through the join and dies away along the start. */
  float past = uDrawn - uLap, on = past - vInk.x;
  float run = past > 0.0 ? smoothstep(-0.05, 0.05, on) * exp(-max(0.0, on) * 5.0) * exp(-past * 1.8) : 0.0;
  light += run * 0.9 * mix(0.085, 1.0, smoothstep(0.0, 0.55, vInk.y));
  vec3 dye = mix(vec3(0.62, 0.70, 0.95), mix(uGlow, uEdge, 0.5 + 0.5 * vThread.y), uColour);
  outColour = vec4(mix(dye, vec3(1.0), 0.55 * hot * drawn) * body * body * light * uShow * 0.30, 1.0);
}`

export const dotVertex = /* glsl */ `
precision highp float;
in vec4 grain;                  /* x, y, z, size. The heart's sunflower spiral */
uniform float uPixel, uGrow;
uniform vec4 uPen;
uniform vec3 uGlow;
out vec3 vColour;
void main() {
  vec4 view = modelViewMatrix * vec4(grain.xyz, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = grain.w * uPixel * 4.0 / -view.z;
  vColour = uGlow * 0.5 * smoothstep(0.6, 1.0, uGrow) * mix(1.0, 0.4, uPen.z);
}`

export const dotFragment = /* glsl */ `
precision highp float;
in vec3 vColour;
out vec4 outColour;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  outColour = vec4(vColour * exp(-d * d * 5.0) * step(d, 1.0), 1.0);
}`

/** Light to screen. Bright silk rolls towards white the way film does, and noise hides banding in the blacks. */
export const finishFragment = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uExposure, uTime;
varying vec2 vUv;
float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 light = max(vec3(0.0), texture2D(tDiffuse, vUv).rgb) * uExposure;
  float peak = max(light.r, max(light.g, light.b));
  vec3 held = light / max(peak, 1e-5) * (1.0 - exp(-peak));
  vec3 c = mix(held, 1.0 - exp(-light), 0.55);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  c += (noise(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 200.0;
  gl_FragColor = vec4(c, 1.0);
}`
