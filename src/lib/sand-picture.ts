/** A moving sand picture in 3D: a ring with sand between two sheets of glass, on a stand. */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Shape,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
} from "three";

import type { SandLook } from "@/lib/sand-look";
import { BUBBLES, createSandWorld } from "@/lib/sand-physics";

/** The glass has a radius of 1. The rest is measured from its middle. */
export const PICTURE = { ring: 1.13, bottom: -1.69, halfWidth: 1.27, nameAt: -1.43 };
const RING_DEPTH = 0.15;
const STAND_DEPTH = 0.32;
/** Sand is a few grains deep. Each simulated grain is drawn once in each layer. */
const LAYERS = [-0.07, 0, 0.07];
const DROPS = 42;

const FRAMES = {
  black: { color: "#151517", text: "#ffffff", roughness: 0.36, reflection: 0.5 },
  white: { color: "#c9cacd", text: "#1d1d20", roughness: 0.5, reflection: 0.3 },
  oak: { color: "#a8763c", text: "#2b1a08", roughness: 0.62, reflection: 0.3 },
};

/** Dark, plain and light sand, with a few grains of gold. */
const TINT = `
uniform vec3 uColor;

vec3 tint(float shade, float seed) {
  vec3 color = mix(uColor * uColor * 0.5 + uColor * 0.26, uColor, smoothstep(0.14, 0.42, shade));
  color = mix(color, mix(uColor, vec3(1.0), 0.66), smoothstep(0.52, 0.84, shade));
  color = mix(color, vec3(0.86, 0.66, 0.28), step(0.984, seed));
  return color * (0.92 + 0.14 * fract(seed * 57.31));
}`;

const GRAIN_VERTEX = `${TINT}
attribute float aShade, aSeed, aSize;
uniform float uPixels;
varying vec3 vColor;
varying float vRound;

void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = max(2.0, 2.0 * aSize * uPixels / -view.z);
  vRound = smoothstep(2.2, 5.0, gl_PointSize);
  vColor = tint(aShade, aSeed) * (0.9 + 1.3 * position.z);
}`;

/** Each point is lit like a small ball, unless it's only a pixel or two. */
const GRAIN_FRAGMENT = `
varying vec3 vColor;
varying float vRound;

void main() {
  vec2 at = gl_PointCoord * 2.0 - 1.0;
  float squared = dot(at, at);
  float alpha = 1.0 - vRound * smoothstep(0.75, 1.0, squared);
  if (alpha < 0.02) discard;
  float light = dot(vec3(at.x, -at.y, sqrt(max(0.0, 1.0 - squared))), vec3(-0.45, 0.65, 0.61));
  gl_FragColor = vec4(vColor * mix(1.02, 0.74 + 0.42 * light, vRound), alpha);
}`;

const DROP_VERTEX = `${TINT}
attribute float aFloor, aSeed;
uniform float uTime, uPixels, uSize;
varying vec3 vColor;
varying float vRound;

void main() {
  float fall = fract(aSeed * 7.13 + uTime * (0.75 + 0.2 * aSeed));
  vec4 view = modelViewMatrix * vec4(position.x, mix(position.y, aFloor, fall * fall), position.z, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = max(1.6, 2.0 * uSize * uPixels / -view.z);
  vRound = smoothstep(2.2, 5.0, gl_PointSize);
  vColor = tint(aSeed, fract(aSeed * 91.7));
}`;

const SURFACE_VERTEX = `
varying vec3 vNormal, vView;
varying vec2 vAt;

void main() {
  vec4 at = vec4(position, 1.0);
  vec3 normal3 = normal;
  #ifdef USE_INSTANCING
    at = instanceMatrix * at;
  #endif
  vec4 view = modelViewMatrix * at;
  vNormal = normalMatrix * normal3;
  vView = -view.xyz;
  vAt = position.xy;
  gl_Position = projectionMatrix * view;
}`;

/** Clear, with a soft band of light across it that shifts as the picture turns. */
const GLASS_FRAGMENT = `
varying vec3 vNormal, vView;
varying vec2 vAt;

void main() {
  vec3 toEye = normalize(vView);
  float across = dot(vAt, normalize(vec2(0.8, -0.6))) + toEye.x * 1.6 + 0.62;
  float band = smoothstep(0.24, 0.0, abs(across)) + 0.6 * smoothstep(0.05, 0.0, abs(across - 0.36));
  float edge = smoothstep(0.8, 1.0, length(vAt));
  float shine = 0.13 * band + 0.05 * (1.0 - length(vAt - vec2(-0.3, 0.45)));
  float alpha = max(0.0, shine) + 0.16 * edge;
  gl_FragColor = vec4(vec3(max(0.0, shine)), alpha);
}`;

const BUBBLE_FRAGMENT = `
uniform vec3 uInk;
varying vec3 vNormal, vView;
varying vec2 vAt;

void main() {
  vec3 toEye = normalize(vView);
  vec3 normal = normalize(vNormal);
  float edge = 1.0 - abs(dot(normal, toEye));
  float shine = pow(max(0.0, dot(normal, normalize(toEye + vec3(-0.7, 0.8, 0.4)))), 40.0);
  float alpha = 0.05 + 0.4 * edge * edge;
  gl_FragColor = vec4(uInk * alpha + vec3(0.9 * shine), min(1.0, alpha + 0.9 * shine));
}`;

function buildRing() {
  const [inner, outer, z, bevel] = [1, PICTURE.ring, RING_DEPTH, 0.022];
  const outline = [
    [inner, -z + bevel],
    [inner + bevel, -z],
    [outer - bevel, -z],
    [outer, -z + bevel],
    [outer, z - bevel],
    [outer - bevel, z],
    [inner + bevel, z],
    [inner, z - bevel],
    [inner, -z + bevel],
  ].map(([r, at]) => new Vector2(r, at));
  // Doubled corners keep the flat sides flat
  const sharp = outline.flatMap((point) => [point, point.clone()]);
  return new LatheGeometry(sharp, 160).rotateX(Math.PI / 2);
}

/** Cut out to fit around the ring. */
function buildStand() {
  const bevel = 0.02;
  const cut = PICTURE.ring + 0.012 + bevel;
  const top = -0.8;
  const inner = Math.sqrt(cut * cut - top * top);
  const shape = new Shape();
  shape.moveTo(-PICTURE.halfWidth + bevel, PICTURE.bottom + bevel);
  shape.lineTo(PICTURE.halfWidth - bevel, PICTURE.bottom + bevel);
  shape.lineTo(1.04 - bevel, top - bevel);
  shape.lineTo(inner, top - bevel);
  shape.absarc(
    0,
    0,
    cut,
    Math.atan2(top, inner),
    Math.PI - Math.atan2(top, inner) - 2 * Math.PI,
    true
  );
  shape.lineTo(-1.04 + bevel, top - bevel);
  shape.closePath();
  const depth = 2 * (STAND_DEPTH - bevel);
  return new ExtrudeGeometry(shape, {
    depth,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
    curveSegments: 72,
  }).translate(0, 0, -depth / 2);
}

export type SandPicture = ReturnType<typeof createSandPicture>;

export function createSandPicture({
  seed,
  progress,
  grain,
  reflections,
}: {
  seed: number;
  progress: number;
  /** What the shiny frame mirrors. */
  reflections: Texture;
  /** Radius of a grain, as a share of the glass. */
  grain: number;
}) {
  const world = createSandWorld({ seed, grain, progress });
  const group = new Group();
  const ring = new Group();
  group.add(ring);

  const uniforms = {
    uColor: { value: new Vector3() },
    uInk: { value: new Vector3() },
    uPixels: { value: 1 },
    uSize: { value: grain * 1.2 },
    uTime: { value: 0 },
  };
  const clear = { transparent: true, premultipliedAlpha: true, depthWrite: false, uniforms };
  const frameMaterial = new MeshStandardMaterial({ envMap: reflections });
  const grainMaterial = new ShaderMaterial({
    uniforms,
    vertexShader: GRAIN_VERTEX,
    fragmentShader: GRAIN_FRAGMENT,
    alphaToCoverage: true,
  });
  const dropMaterial = new ShaderMaterial({
    uniforms,
    vertexShader: DROP_VERTEX,
    fragmentShader: GRAIN_FRAGMENT,
  });
  const glassMaterial = new ShaderMaterial({
    ...clear,
    vertexShader: SURFACE_VERTEX,
    fragmentShader: GLASS_FRAGMENT,
    side: DoubleSide,
  });
  const bubbleMaterial = new ShaderMaterial({
    ...clear,
    vertexShader: SURFACE_VERTEX,
    fragmentShader: BUBBLE_FRAGMENT,
  });
  const nameMaterial = new MeshBasicMaterial({ transparent: true, depthWrite: false });

  ring.add(new Mesh(buildRing(), frameMaterial));
  group.add(new Mesh(buildStand(), frameMaterial));
  const glass = new Mesh(new CircleGeometry(1, 96), glassMaterial);
  glass.position.z = 0.12;
  glass.renderOrder = 3;
  group.add(glass);

  const namePlate = new Mesh(new PlaneGeometry(2, 0.34), nameMaterial);
  namePlate.position.set(0, PICTURE.nameAt, STAND_DEPTH + 0.004);
  namePlate.renderOrder = 1;
  namePlate.visible = false;
  group.add(namePlate);

  // ---- The bubbles that hold up the sand
  const places: Matrix4[] = [];
  const half = Math.sqrt(1 - BUBBLES.y ** 2);
  for (let at = -half + 0.03, i = 0; at < half - 0.02; i++) {
    const size = 0.018 + 0.014 * Math.abs(Math.sin(i * 2.4 + seed));
    const place = new Matrix4().makeScale(size, size, size);
    place.setPosition(
      at + size,
      BUBBLES.y + 0.01 * Math.sin(i * 1.7 + seed),
      0.03 * Math.cos(i * 2.1)
    );
    places.push(place);
    at += size * 2;
  }
  const bubbles = new InstancedMesh(new IcosahedronGeometry(1, 2), bubbleMaterial, places.length);
  places.forEach((place, i) => bubbles.setMatrixAt(i, place));
  bubbles.renderOrder = 2;
  ring.add(bubbles);

  // ---- Grains
  const total = world.count * LAYERS.length;
  const offsets = new Float32Array(total * 2);
  const position = new BufferAttribute(new Float32Array(total * 3), 3);
  const shade = new BufferAttribute(new Float32Array(total), 1);
  const seeds = new Float32Array(total);
  const sizes = new Float32Array(total);
  const scatter = (i: number, by: number) => {
    const value = Math.sin(i * by + seed) * 43758.5453;
    return value - Math.floor(value);
  };
  for (let i = 0; i < total; i++) {
    const layer = Math.floor(i / world.count);
    // The middle one is where the simulation has it, the others fill the holes between
    offsets[i * 2] = layer === 1 ? 0 : (scatter(i, 12.9898) - 0.5) * grain * 1.8;
    offsets[i * 2 + 1] = layer === 1 ? 0 : (scatter(i, 78.233) - 0.5) * grain * 1.8;
    position.setZ(i, LAYERS[layer] + (scatter(i, 37.719) - 0.5) * 0.05);
    seeds[i] = scatter(i, 93.989);
    sizes[i] = world.radius[i % world.count] * 1.16;
  }
  const grains = new Points(new BufferGeometry(), grainMaterial);
  grains.geometry.setAttribute("position", position);
  grains.geometry.setAttribute("aShade", shade);
  grains.geometry.setAttribute("aSeed", new BufferAttribute(seeds, 1));
  grains.geometry.setAttribute("aSize", new BufferAttribute(sizes, 1));
  grains.frustumCulled = false;
  group.add(grains);

  // ---- Thin streams that show the clock is running, between the grains that really fall
  const dropPlaces = Array.from({ length: DROPS * world.gaps.length }, (_, i) => [
    world.gaps[i % world.gaps.length] + (scatter(i, 3.17) - 0.5) * 0.022,
    BUBBLES.y - 0.02,
    (scatter(i, 5.71) - 0.5) * 0.08,
  ]);
  const floors = new BufferAttribute(new Float32Array(dropPlaces.length), 1);
  const drops = new Points(new BufferGeometry(), dropMaterial);
  drops.geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(dropPlaces.flat()), 3)
  );
  drops.geometry.setAttribute(
    "aSeed",
    new BufferAttribute(
      Float32Array.from(dropPlaces, (_, i) => scatter(i, 1.931)),
      1
    )
  );
  drops.geometry.setAttribute("aFloor", floors);
  drops.frustumCulled = false;
  drops.visible = false;
  group.add(drops);

  const refresh = () => {
    for (let layer = 0, i = 0; layer < LAYERS.length; layer++) {
      for (let g = 0; g < world.count; g++, i++) {
        position.array[i * 3] = world.x[g] + offsets[i * 2];
        position.array[i * 3 + 1] = world.y[g] + offsets[i * 2 + 1];
        shade.array[i] = world.shade[g];
      }
    }
    position.needsUpdate = true;
    shade.needsUpdate = true;
    ring.rotation.z = world.angle;
  };
  const measureFloors = () => {
    const heights = world.gaps.map(world.surfaceAt);
    dropPlaces.forEach((_, i) => floors.setX(i, heights[i % heights.length]));
    floors.needsUpdate = true;
  };
  refresh();
  measureFloors();

  let nameKey = "";
  return {
    group,
    world,
    uniforms,
    drops,
    refresh,
    measureFloors,

    setLook: (look: SandLook, isDark: boolean) => {
      const frame = FRAMES[look.frame ?? (isDark ? "white" : "black")];
      frameMaterial.color.set(frame.color);
      frameMaterial.roughness = frame.roughness;
      // Black would disappear into a black page
      frameMaterial.envMapIntensity = isDark && frame === FRAMES.black ? 1.1 : frame.reflection;
      const { r, g, b } = new Color(look.color).convertLinearToSRGB();
      uniforms.uColor.value.set(r, g, b);
      return frame.text;
    },

    /** Prints the name on the front of the stand. */
    setName: (name: string, color: string, fontFamily: string) => {
      const key = `${name}|${color}|${fontFamily}`;
      if (key === nameKey) return;
      nameKey = key;
      const canvas = document.createElement("canvas");
      canvas.width = 1024;
      canvas.height = 174;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.font = `600 112px ${fontFamily}`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillStyle = color;
      let text = name;
      while (text.length > 1 && context.measureText(text).width > 980) {
        text = `${text.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
      }
      context.fillText(text, 512, 92);
      nameMaterial.map?.dispose();
      nameMaterial.map = new CanvasTexture(canvas);
      nameMaterial.map.colorSpace = SRGBColorSpace;
      nameMaterial.map.anisotropy = 8;
      nameMaterial.needsUpdate = true;
      namePlate.visible = true;
    },

    dispose: () => {
      group.traverse((item) => {
        if (item instanceof Mesh || item instanceof Points) item.geometry.dispose();
      });
      bubbles.dispose();
      nameMaterial.map?.dispose();
      [
        frameMaterial,
        grainMaterial,
        dropMaterial,
        glassMaterial,
        bubbleMaterial,
        nameMaterial,
      ].forEach((material) => material.dispose());
    },
  };
}
