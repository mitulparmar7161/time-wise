/**
 * The 3D stage: a moving sand picture on a pedestal, with a time and its name on the pedestal's
 * face, and other people's pictures on smaller pedestals behind it. Sand falls as the day passes,
 * in step with how much is done, and stops during a break. Loaded on demand, because three.js is
 * large.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  EdgesGeometry,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  Plane,
  PMREMGenerator,
  PointLight,
  Raycaster,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js";
import { Font } from "three/examples/jsm/loaders/FontLoader.js";

import type { SandLook } from "@/lib/sand-look";
import { FINGER, seedFrom } from "@/lib/sand-physics";
import { createSandPicture, PICTURE, SandPicture } from "@/lib/sand-picture";

import archivo from "./stage-font/archivo-bold.json";

/** One person's sand picture. */
export interface Figure {
  /** Stays the same for as long as they're on the stage. */
  id: string;
  /** Gives everyone their own mountains. */
  seed: string;
  /** On the stand of the picture. */
  name: string;
  look: SandLook;
  /** 0 to 1 */
  progress: number;
  /** Sand is falling. */
  isRunning: boolean;
}

export interface StageState {
  front: Figure;
  /**
   * The people behind it, with a time for their pedestal. The font only has digits, capitals,
   * colons and apostrophes. Those that don't fit are left out, from the end.
   */
  behind: (Figure & { text: string })[];
  /** Another time of day is being looked at. */
  isPreview: boolean;
  /** On the face of the pedestal, in the same font. */
  text: string;
  /** Says what the text is, in smaller letters above it. */
  label: string;
}

/** Where parts of the picture are, in pixels inside the space. */
export interface StageAnchors {
  side: number;
  top: number;
  bottom: number;
  middle: { x: number; y: number };
  radius: number;
  /** Size of the finger that moves the sand. */
  fingertip: number;
  /** The pictures behind, down to the foot of their pedestals. */
  behind: { id: string; left: number; top: number; width: number; height: number }[];
}

/** Slower while only the thin streams fall. */
const CALM_FRAME_MS = 32;
const FRAME_MS = 14;
const PEDESTAL = { radius: 1.42, height: 0.76 };
const TEXT = { radius: PEDESTAL.radius, size: 0.42, depth: 0.05, spacing: 0.07, maxWidth: 2.2 };
const LABEL = { radius: PEDESTAL.radius, size: 0.145, depth: 0.02, spacing: 0.12, maxWidth: 2.1 };
const SCALE = 0.89;
const PICTURE_HEIGHT = -PICTURE.bottom * SCALE;
const GRAIN = 0.0085;
/** The picture stands at a slight angle. */
const TURN = -0.2;
/** A light in the colour of the sand that follows the pointer. It never moves the picture. */
const LAMP = { height: 0.95, reach: 3, follow: 9, fade: 6 };
/** The other lights, and how much they dim while the lamp is on. */
const SUN = { power: 2.1, dim: 0.2 };
const SKY = { power: 1.5, dim: 0.2 };
/**
 * Pictures behind the main one: how many at most, how far back, and how large next to it. In
 * pixels: the room for a name under each, its width, and the distance to what's on the page. They
 * only get smaller than `small` while their pedestals are at least `readable` pixels wide.
 */
const BEHIND = {
  most: 6,
  z: -2.3,
  largest: 0.64,
  small: 0.4,
  smallest: 0.34,
  tag: 26,
  name: 84,
  gap: 14,
  readable: 76,
};
/** For the small pictures. Fewer grains, which look the same size from there. */
const COARSE_GRAIN = GRAIN / BEHIND.small;
/** The middle part of a pedestal that has the time on it. The main one never covers this. */
const FACE = 0.8;
/**
 * When enough people don't fit, everything gets smaller to make room, down to `small`, and down to
 * `least` when nobody would fit.
 */
const CROWD = { enough: 4, small: 0.8, least: 0.7, step: 0.04, speed: 6 };
/** How long a picture takes to come to the front, in seconds. */
const MOVE_SECONDS = 0.8;
/** What has to fit in the space on the page, in scene units. */
const FRAME = { width: 3.2, height: 4.02, center: new Vector3(0, 0.67, 0) };
const DISTANCE = 8.5;
const ELEVATION = 0.2;

const SHADOW_VERTEX = `
varying vec3 vPosition;

void main() {
  vPosition = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SHADOW_FRAGMENT = `
varying vec3 vPosition;

void main() {
  float alpha = 0.34 * (1.0 - smoothstep(0.45, 1.0, length(vPosition.xy)));
  gl_FragColor = vec4(0.0, 0.0, 0.0, alpha);
}`;

/** Grid lines on the floor, ceiling, back and sides of the room around the pedestal. */
function buildRoom() {
  const [x, bottom, top, back, front] = [6, -PEDESTAL.height, 4.44, -4.8, 7.2];
  const step = 1.2;
  const lines: number[] = [];
  const steps = (from: number, to: number) =>
    Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

  for (const at of steps(-x, x)) {
    lines.push(at, bottom, back, at, bottom, front, at, top, back, at, top, front);
    lines.push(at, bottom, back, at, top, back);
  }
  for (const at of steps(back, front)) {
    lines.push(-x, bottom, at, x, bottom, at, -x, top, at, x, top, at);
    for (const side of [-x, x]) lines.push(side, bottom, at, side, top, at);
  }
  for (const at of steps(bottom, top)) {
    lines.push(-x, at, back, x, at, back);
    for (const side of [-x, x]) lines.push(side, at, back, side, at, front);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(lines), 3));
  return geometry;
}

/** Where a picture stands. */
interface Pose {
  x: number;
  y: number;
  z: number;
  scale: number;
  turn: number;
}

/** A place behind the main picture. */
interface Slot {
  x: number;
  size: number;
  /** Room for its name, in pixels. */
  room: number;
}

/** A picture on the stage, on its way to a place: a slot, the front, or away. */
interface Actor {
  figure: Figure;
  picture: SandPicture;
  grain: number;
  place: number | "front" | "away";
  from: Pose;
  /** 0 to 1, how far it is on its way. */
  way: number;
  /** Towards the front they pass before the others, and on the way back behind them. */
  bow: number;
}

const FRONT: Pose = { x: 0, y: PICTURE_HEIGHT, z: 0, scale: SCALE, turn: TURN };
/** Too small to see. */
const AWAY: Pose = { x: 0, y: 0, z: BEHIND.z * 1.6, scale: 0.001, turn: 0 };

const poseInSlot = ({ x, size }: Slot): Pose => ({
  x,
  y: PEDESTAL.height * (size - 1) + PICTURE_HEIGHT * size,
  z: BEHIND.z,
  scale: SCALE * size,
  turn: x < 0 ? 0.3 : -0.4, // Slightly towards the middle
});

const font = new Font(archivo as unknown as ConstructorParameters<typeof Font>[0]);
const glyphs: Record<string, { ha: number }> = archivo.glyphs;

const letterCache = new Map<string, TextGeometry>();

/** Letters stand along a curve around the middle, each one facing outwards. */
function layText(group: Group, text: string, style: typeof TEXT, materials: MeshLambertMaterial[]) {
  group.clear();
  const widths = [...text].map(
    (char) => (glyphs[char]?.ha ?? 0) / archivo.resolution + style.spacing
  );
  const total = widths.reduce((sum, width) => sum + width, 0);
  const size = Math.min(style.size, style.maxWidth / Math.max(total, 0.01));

  let along = -total / 2;
  [...text].forEach((char, i) => {
    const middle = (along + widths[i] / 2) * size;
    along += widths[i];
    if (!char.trim() || !glyphs[char]) return;

    const key = `${char} ${size.toFixed(3)} ${style.depth}`;
    let geometry = letterCache.get(key);
    if (!geometry) {
      geometry = new TextGeometry(char, {
        font,
        size,
        depth: style.depth,
        curveSegments: 8,
        bevelEnabled: false,
      });
      geometry.translate(((style.spacing - widths[i]) * size) / 2, 0, -style.depth / 2);
      letterCache.set(key, geometry);
    }
    const letter = new Mesh(geometry, materials); // Front, then sides
    const angle = middle / style.radius;
    letter.position.set(Math.sin(angle) * style.radius, 0, Math.cos(angle) * style.radius);
    letter.rotation.y = angle;
    group.add(letter);
  });
}

/**
 * Draws on the canvas until stopped. The pedestal is centred on `space`, an element that can be
 * smaller than the canvas, so the room can fill the page behind the text. The pictures behind it
 * keep clear of the `obstacles`.
 */
export function startStage({
  canvas,
  space,
  obstacles,
  getState,
  onAnchors,
}: {
  canvas: HTMLCanvasElement;
  space: HTMLElement;
  obstacles: HTMLElement[];
  getState: () => StageState;
  onAnchors: (anchors: StageAnchors) => void;
}) {
  const attributes: WebGLContextAttributes = {
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  };
  const open = (extra?: WebGLContextAttributes) =>
    canvas.getContext("webgl2", { ...attributes, ...extra }) as WebGL2RenderingContext | null;
  const fast = open({ failIfMajorPerformanceCaveat: true });
  const context = fast ?? open();
  if (!context) return null; // The page works without it

  const renderer = new WebGLRenderer({ canvas, context, ...attributes });
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  camera.position
    .set(0, Math.sin(ELEVATION), Math.cos(ELEVATION))
    .multiplyScalar(DISTANCE)
    .add(FRAME.center);
  camera.lookAt(FRAME.center);
  const sun = new DirectionalLight(0xffffff, SUN.power);
  sun.position.set(-3, 5, 6);
  const lamp = new PointLight(0xffffff, 0, LAMP.reach);
  const sky = new HemisphereLight(0xffffff, 0x999999, SKY.power);
  scene.add(sun, sky, lamp);

  const environment = new PMREMGenerator(renderer);
  const reflections = environment.fromScene(new RoomEnvironment(), 0.04);
  environment.dispose();

  const lineMaterial = new LineBasicMaterial({ depthWrite: false });
  const ringMaterial = new LineBasicMaterial();
  const stoneMaterial = new MeshLambertMaterial();
  const textMaterial = new MeshLambertMaterial();
  const textSideMaterial = new MeshLambertMaterial();
  const labelMaterial = new MeshLambertMaterial();
  const shadowMaterial = new ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    vertexShader: SHADOW_VERTEX,
    fragmentShader: SHADOW_FRAGMENT,
  });

  const room = new LineSegments(buildRoom(), lineMaterial);
  room.renderOrder = -1; // Drawn first, so its lines never cross what stands in it
  scene.add(room);
  const cylinder = new CylinderGeometry(PEDESTAL.radius, PEDESTAL.radius, PEDESTAL.height, 128);
  const circle = new EdgesGeometry(new CircleGeometry(PEDESTAL.radius - 0.12, 128));
  const disc = new CircleGeometry(1, 64);
  /** Its origin is in the middle of the top. */
  const buildPedestal = () => {
    const pedestal = new Mesh(cylinder, stoneMaterial);
    pedestal.position.y = -PEDESTAL.height / 2;
    const ring = new LineSegments(circle, ringMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.004;
    const shadow = new Mesh(disc, shadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.006;
    shadow.scale.set(1.36, 0.62, 1);
    shadow.rotation.z = TURN;
    return new Group().add(pedestal, ring, shadow);
  };
  scene.add(buildPedestal());

  /** Measures things on the main picture, wherever that is on its way. */
  const place = new Group();
  place.scale.setScalar(SCALE);
  place.position.y = PICTURE_HEIGHT;
  scene.add(place);

  const smallPedestals = Array.from({ length: BEHIND.most }, () => {
    const group = buildPedestal();
    const words = new Group();
    words.position.y = -0.525;
    group.add(words);
    group.visible = false;
    scene.add(group);
    return { group, words, shown: "" };
  });
  let slots: Slot[] = [];
  let slotsKey = "";
  /** How large everything is, on its way to how large it should be to make room. */
  let zoom = 1;
  let zoomTo = 1;

  const actors = new Map<string, Actor>();
  const getFront = () => actors.get(getState().front.id)?.picture;

  const createPicture = ({ seed, progress }: Figure, grain: number) => {
    const picture = createSandPicture({
      seed: seedFrom(seed),
      progress,
      grain,
      reflections: reflections.texture,
    });
    scene.add(picture.group);
    return picture;
  };
  const removePicture = ({ group, dispose }: SandPicture) => {
    group.removeFromParent();
    dispose();
  };

  const poseOf = (at: Actor["place"]): Pose =>
    at === "front" ? FRONT : at === "away" || !slots[at] ? AWAY : poseInSlot(slots[at]);

  /** Where it is right now, on its way or not. */
  const poseNow = ({ from, place: at, way, bow }: Actor): Pose => {
    const to = poseOf(at);
    if (way >= 1) return to;
    const eased = way < 0.5 ? 4 * way ** 3 : 1 - (2 - 2 * way) ** 3 / 2;
    const between = (key: keyof Pose) => from[key] + (to[key] - from[key]) * eased;
    return {
      x: between("x"),
      y: between("y"),
      z: between("z") + bow * Math.sin(Math.PI * eased),
      scale: between("scale"),
      turn: between("turn"),
    };
  };

  const send = (actor: Actor, to: Actor["place"]) => {
    if (actor.place === to) return;
    actor.from = poseNow(actor);
    actor.bow = to === "front" ? 1 : actor.place === "front" ? -1.7 : 0;
    actor.place = to;
    actor.way = isStill() ? 1 : 0;
    if (to === "front") return;
    actor.picture.world.touch(null);
    actor.picture.world.hold(null);
  };

  /** Puts someone on the stage, or updates them when they're there already. */
  const enter = (figure: Figure, to: Actor["place"]) => {
    const grain = to === "front" ? GRAIN : COARSE_GRAIN;
    const actor = actors.get(figure.id);
    if (!actor) {
      const isFirst = actors.size === 0;
      // Starts a little earlier in the day, so some sand falls straight away
      const early = isFirst && !isStill() ? 0.016 : 0;
      const start = { ...figure, progress: Math.max(0, figure.progress - early) };
      actors.set(figure.id, {
        figure,
        picture: createPicture(start, grain),
        grain,
        place: to,
        from: to === "front" ? AWAY : { ...poseOf(to), scale: AWAY.scale },
        way: isFirst || isStill() ? 1 : 0,
        bow: 0,
      });
      return;
    }
    if (actor.figure.seed !== figure.seed || actor.grain > grain) {
      removePicture(actor.picture);
      actor.picture = createPicture(figure, grain);
      actor.grain = grain;
    }
    actor.figure = figure;
    send(actor, to);
  };

  /** Everyone keeps their place, and whoever makes room for the front one gets the place it had. */
  const updateActors = ({ front, behind }: StageState) => {
    const shown = behind.slice(0, slots.length);
    const ids = new Set([front, ...shown].map(({ id }) => id));
    actors.forEach((actor, id) => !ids.has(id) && send(actor, "away"));
    enter(front, "front");

    const taken = new Set<Actor["place"]>();
    const waiting = shown.filter((figure) => {
      const at = actors.get(figure.id)?.place;
      if (typeof at !== "number" || !slots[at] || taken.has(at)) return true;
      taken.add(at);
      enter(figure, at);
      return false;
    });
    waiting.forEach((figure) => {
      const free = slots.findIndex((_, i) => !taken.has(i));
      taken.add(free);
      enter(figure, free);
    });
  };

  const words = new Group();
  const label = new Group();
  words.position.y = -0.61;
  label.position.y = -0.215;
  scene.add(words, label);
  let shownText = "";
  let shownLabel = "";

  // Without a graphics card, moving this all day would keep the processor busy
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const isStill = () => !fast || motion.matches;
  let request = 0;
  let last = 0;
  let time = 0;
  const lampTo = new Vector3();
  let glow = 0;
  let glowTo = 0;
  let lampPower = 0; // Dark frames need more light to show it
  let anchorsKey = "";
  let sizeKey = "";
  /** Pixels on the page for one scene unit, at the middle of the scene. */
  let unit = 1;
  /** The same for grains on the canvas, which can be finer than the page. */
  let pixels = 1;

  const applyColors = ({ front }: StageState) => {
    const style = getComputedStyle(canvas);
    const raw = (color: string) =>
      (color.match(/[\d.]+/g) ?? ["0", "0", "0"]).slice(0, 3).map((part) => Number(part) / 255);
    const ink = new Color().setStyle(style.color);
    const page = new Color().setStyle(style.backgroundColor);
    const isDark = page.getHSL({ h: 0, s: 0, l: 0 }).l < 0.5;
    actors.forEach(({ picture, figure: { look, name }, place: at }) => {
      picture.uniforms.uInk.value.fromArray(raw(style.color));
      const { text, glow: power } = picture.setLook(look, isDark);
      picture.setName(name, text, style.fontFamily);
      if (at === "front") lampPower = power;
    });
    ringMaterial.color.setStyle(style.borderTopColor);
    lineMaterial.color.copy(ringMaterial.color).lerp(page, 0.3);
    labelMaterial.color.copy(ink).lerp(page, 0.15);
    lamp.color.set(front.look.color);
    lamp.color.multiplyScalar(1 / Math.max(lamp.color.r, lamp.color.g, lamp.color.b, 0.05));
    textMaterial.color.copy(ink);
    textSideMaterial.color.copy(ink).lerp(page, isDark ? 0.72 : 0.2);
    stoneMaterial.color.copy(page).lerp(ink, isDark ? 0.022 : 0.16);
  };

  const getRatio = () => Math.min(window.devicePixelRatio || 1, 2);

  const applySize = () => {
    const { width, height } = canvas.getBoundingClientRect();
    const target = space.getBoundingClientRect();
    if (!width || !height || !target.width || !target.height) return false;

    const key = `${width} ${height} ${getRatio()}`;
    if (key !== sizeKey) {
      renderer.setPixelRatio(getRatio());
      renderer.setSize(width, height, false);
      sizeKey = key;
    }
    return true;
  };

  /** Fits the scene into the space, wherever that is on the canvas, or makes it smaller. */
  const aim = (scale: number) => {
    const { width, height, left, top } = canvas.getBoundingClientRect();
    const target = space.getBoundingClientRect();
    unit = Math.min((target.width * 1.08) / FRAME.width, target.height / FRAME.height) * scale;
    camera.fov = (2 * Math.atan(height / (2 * DISTANCE * unit)) * 180) / Math.PI;
    camera.aspect = width / height;
    camera.setViewOffset(
      width,
      height,
      width / 2 - (target.left - left + target.width / 2),
      height / 2 - (target.top - top + target.height / 2),
      width,
      height
    );
    camera.updateMatrixWorld();
    pixels = getRatio() * DISTANCE * unit;
  };

  /** From the scene to the window. */
  const toWindow = (x: number, y: number, z: number) => {
    const box = canvas.getBoundingClientRect();
    const point = new Vector3(x, y, z).project(camera);
    return {
      x: box.left + ((point.x + 1) / 2) * box.width,
      y: box.top + ((1 - point.y) / 2) * box.height,
    };
  };

  /** The space a picture of this size takes in the window, when it's this far to the side. */
  const measureSlot = ({ x, size }: Pick<Slot, "x" | "size">) => {
    const radius = PEDESTAL.radius * size;
    const y = PEDESTAL.height * (size - 1) + PICTURE_HEIGHT * size;
    const left = toWindow(x - radius, -PEDESTAL.height, BEHIND.z).x;
    const right = toWindow(x + radius, -PEDESTAL.height, BEHIND.z).x;
    return {
      left,
      width: right - left,
      top: toWindow(x, y + PICTURE.ring * SCALE * size, BEHIND.z).y,
      bottom: toWindow(x, -PEDESTAL.height, BEHIND.z + radius).y,
    };
  };

  /** Finds places for the people behind, and how large everything can be with them. */
  const arrange = (count: number) => {
    const wanted = Math.min(count, BEHIND.most);
    const boxes = [canvas, space, ...obstacles].map((item) => item.getBoundingClientRect());
    const key = JSON.stringify([wanted, boxes]);
    if (key === slotsKey) return;
    slotsKey = key;

    slots = [];
    zoomTo = 1;
    for (let scale = 1; wanted && scale >= CROWD.least - 0.001; scale -= CROWD.step) {
      const enough = scale > CROWD.small - 0.001 ? Math.min(wanted, CROWD.enough) : 1;
      if (slots.length >= enough) break;
      aim(scale);
      const found = findSlots(wanted);
      if (found.length > slots.length) [slots, zoomTo] = [found, scale];
    }
  };

  /**
   * Finds the largest pictures that fit beside the main pedestal, clear of what's on the page and
   * with their times in sight.
   */
  const findSlots = (wanted: number): Slot[] => {
    const box = canvas.getBoundingClientRect();
    const blocks = obstacles.map((item) => item.getBoundingClientRect()).filter((b) => b.width);
    const middle = toWindow(0, 0, 0).x;
    // The widest part of the main pedestal from here, which is a little in front of its middle
    const lean = PEDESTAL.radius / camera.position.z;
    const edge =
      toWindow(PEDESTAL.radius * Math.sqrt(1 - lean ** 2), 0, PEDESTAL.radius * lean).x - middle;
    let best: { left: number; right: number; size: number; width: number; space: number[] } | null =
      null;

    for (let size = BEHIND.largest; size >= BEHIND.smallest - 0.001; size -= 0.02) {
      const { width, top, bottom } = measureSlot({ x: 0, size });
      if (size < BEHIND.small - 0.001 && width < BEHIND.readable) break;
      const near = blocks.filter((b) => b.top < bottom + BEHIND.tag && b.bottom > top);
      const isLeft = (b: DOMRect) => b.left + b.right < middle * 2;
      const from = Math.max(box.left + 4, ...near.filter(isLeft).map((b) => b.right + BEHIND.gap));
      const to = Math.min(
        box.right - 4,
        ...near.filter((b) => !isLeft(b)).map((b) => b.left - BEHIND.gap)
      );
      const space = [middle - edge - from, to - middle - edge];
      const { first, each, last } = getTightRow(width);
      const [left, right] = space.map((room) =>
        Math.max(0, Math.floor((room - first - last) / each) + 1)
      );
      const total = Math.min(wanted, left + right);
      if (total > (best ? Math.min(wanted, best.left + best.right) : 0)) {
        best = { left, right, size, width, space };
      }
      if (total === wanted) break;
    }
    if (!best) return [];

    const total = Math.min(wanted, best.left + best.right);
    const right = Math.min(best.right, Math.max(Math.ceil(total / 2), total - best.left));
    const { size, width, space } = best;
    const perPixel = (2 * PEDESTAL.radius * size) / width;
    const line = (many: number, room: number, side: 1 | -1) => {
      // Spreads out as far as there's room for, up to a comfortable distance
      const tight = getTightRow(width);
      const wide = { first: tight.last * 1.2, each: tight.each * 1.2, last: tight.last * 1.2 };
      const measure = (row: typeof tight) => row.first + row.each * (many - 1) + row.last;
      const share = (room - measure(tight)) / (measure(wide) - measure(tight));
      const spread = (key: keyof typeof tight) =>
        tight[key] + (wide[key] - tight[key]) * Math.min(1, Math.max(0, share));
      return Array.from({ length: many }, (_, i) => ({
        x: side * (edge + spread("first") + spread("each") * i) * perPixel,
        size,
        room: spread("each"),
      }));
    };
    return [...line(right, space[1], 1), ...line(total - right, space[0], -1)].sort(
      (a, b) => Math.abs(a.x) - Math.abs(b.x)
    );
  };

  /**
   * The closest that pedestals of this width can stand, in pixels: the middle of the first one from
   * the edge of the main pedestal, from one to the next, and the room after the last one.
   */
  const getTightRow = (width: number) => {
    const each = Math.max(width, BEHIND.name);
    return { first: (width * FACE) / 2, each, last: each / 2 };
  };

  /** Tells the page where to put its notes, and where the pictures can be reached. */
  const reportAnchors = () => {
    const box = space.getBoundingClientRect();
    const locate = (x: number, y: number) => {
      const at = place.localToWorld(new Vector3(x, y, 0));
      const point = toWindow(at.x, at.y, at.z);
      return { x: Math.round(point.x - box.left), y: Math.round(point.y - box.top) };
    };
    const middle = locate(0, 0);
    const side = locate(PICTURE.ring, 0).x;
    const anchors: StageAnchors = {
      side: side + 8,
      top: locate(0, 0.45).y,
      bottom: locate(0, -0.5).y,
      middle,
      radius: side - middle.x,
      fingertip: Math.max(8, locate(FINGER, 0).x - middle.x),
      behind: [...actors.values()]
        .filter(({ place: at }) => typeof at === "number")
        .map(({ figure, place: at }) => {
          const slot = slots[at as number];
          const { left, width, top, bottom } = measureSlot(slot);
          return {
            id: figure.id,
            left: Math.round(left + (width - slot.room) / 2 - box.left),
            top: Math.round(top - box.top),
            width: Math.round(slot.room),
            height: Math.round(bottom - top),
          };
        })
        .sort((a, b) => a.left - b.left),
    };
    const key = JSON.stringify(anchors);
    if (key === anchorsKey) return;
    anchorsKey = key;
    onAnchors(anchors);
  };

  const draw = (state: StageState) => {
    if (state.label !== shownLabel) {
      layText(label, state.label, LABEL, [labelMaterial, textSideMaterial]);
      shownLabel = state.label;
    }
    if (state.text !== shownText) {
      layText(words, state.text, TEXT, [textMaterial, textSideMaterial]);
      shownText = state.text;
    }
    smallPedestals.forEach((small, i) => {
      const slot = slots[i];
      const actor = [...actors.values()].find(({ place: at }) => at === i);
      small.group.visible = !!slot && !!actor;
      if (!slot || !actor) return;
      const text = state.behind.find(({ id }) => id === actor.figure.id)?.text ?? "";
      if (text !== small.shown) {
        layText(small.words, text, TEXT, [textMaterial, textSideMaterial]);
        small.shown = text;
      }
      small.group.position.set(slot.x, PEDESTAL.height * (slot.size - 1), BEHIND.z);
      small.group.scale.setScalar(slot.size);
      small.words.rotation.y = (slot.x < 0 ? 1 : -1) * 0.2;
    });
    actors.forEach((actor) => {
      const { x, y, z, scale, turn } = poseNow(actor);
      const { group, uniforms } = actor.picture;
      group.position.set(x, y, z);
      group.scale.setScalar(scale);
      group.rotation.y = turn;
      uniforms.uPixels.value = pixels * scale;
    });
    applyColors(state);
    renderer.render(scene, camera);
    reportAnchors();
  };

  const frame = (now: number) => {
    request = 0;
    if (document.hidden) return;
    if (!applySize()) return;
    const state = getState();
    arrange(state.behind.length);
    aim(zoom);
    updateActors(state);

    const all = [...actors.values()];
    const isMoving = all.some(({ way, picture }) => way < 1 || !picture.world.isAsleep);
    const isLampMoving = lamp.position.distanceTo(lampTo) > 0.01 || Math.abs(glow - glowTo) > 0.01;
    const isCalm = !isMoving && !isLampMoving && zoom === zoomTo;
    if (now - last < (isCalm ? CALM_FRAME_MS : FRAME_MS)) return wake();
    const elapsed = Math.min(0.05, (now - last) / 1000);
    const passed = Math.min(0.12, (now - last) / 1000); // Keeps moves short on slow computers
    last = now;
    time += elapsed;

    const isNear = isStill() || Math.abs(zoom - zoomTo) < 0.002;
    zoom = isNear ? zoomTo : zoom + (zoomTo - zoom) * Math.min(1, passed * CROWD.speed);
    aim(zoom);

    let isBusy = zoom !== zoomTo;
    all.forEach((actor) => {
      const { figure, place: at } = actor;
      const { world, drops, uniforms, refresh, measureFloors } = actor.picture;
      const isPreview = at === "front" && state.isPreview;
      const wasMoving = !world.isAsleep;
      world.setProgress(figure.progress, isPreview, isStill());
      world.step(elapsed);
      if (wasMoving || !world.isAsleep) refresh();
      if (wasMoving && world.angle === 0) measureFloors();
      actor.way = Math.min(1, actor.way + passed / MOVE_SECONDS);

      // The thin streams stop on a break, after the day is done, and while it's being played with
      const isRunning = figure.isRunning && !isPreview && figure.progress < 0.999 && !isStill();
      drops.visible = isRunning && world.angle === 0;
      if (isRunning) uniforms.uTime.value = time;
      isBusy ||= isRunning || !world.isAsleep || actor.way < 1;

      if (at === "away" && actor.way >= 1) {
        removePicture(actor.picture);
        actors.delete(figure.id);
      }
    });

    lamp.position.lerp(lampTo, isLampMoving ? Math.min(1, elapsed * LAMP.follow) : 1);
    glow = isLampMoving ? glow + (glowTo - glow) * Math.min(1, elapsed * LAMP.fade) : glowTo;
    lamp.intensity = glow * lampPower;
    sun.intensity = SUN.power * (1 - SUN.dim * glow);
    sky.intensity = SKY.power * (1 - SKY.dim * glow);

    draw(state);
    if (isBusy || isLampMoving) wake();
  };

  function wake() {
    request ||= requestAnimationFrame(frame);
  }

  /** Where a point in the window is in the scene, this far in front of the glass. */
  const caster = new Raycaster();
  const locate = (clientX: number, clientY: number, height: number) => {
    const box = canvas.getBoundingClientRect();
    const at = new Vector2(
      ((clientX - box.left) / box.width) * 2 - 1,
      1 - ((clientY - box.top) / box.height) * 2
    );
    caster.setFromCamera(at, camera);
    const plane = new Plane(new Vector3(0, 0, 1), -height);
    return caster.ray.intersectPlane(plane, new Vector3()) ?? new Vector3();
  };

  const resize = new ResizeObserver(wake);
  resize.observe(canvas);
  resize.observe(space);
  obstacles.forEach((item) => resize.observe(item));
  document.addEventListener("visibilitychange", wake);
  wake();

  return {
    wake,
    /** A point in the window, measured on the glass. */
    locateOnGlass: (clientX: number, clientY: number) =>
      place.worldToLocal(locate(clientX, clientY, 0)),
    /** Turns the ring to an angle, or lets go of it. */
    hold: (angle: number | null) => {
      getFront()?.world.hold(angle);
      wake();
    },
    /** How far the ring has been turned. */
    getAngle: () => getFront()?.world.angle ?? 0,
    /** Turns it over once: 1 to the left, -1 to the right. */
    turnOver: (way: 1 | -1) => {
      getFront()?.world.turnOver(way);
      wake();
    },
    /** Moves a finger through the sand, or lifts it. */
    touch: (at: { x: number; y: number } | null) => {
      getFront()?.world.touch(at);
      wake();
    },
    /** Shines a light where the pointer is in the window, or puts it out. */
    shine: (at: { x: number; y: number } | null) => {
      if (isStill()) return;
      glowTo = at ? 1 : 0;
      if (at) lampTo.copy(locate(at.x, at.y, LAMP.height));
      if (glow < 0.01) lamp.position.copy(lampTo); // Comes on where the pointer is
      wake();
    },
    stop: () => {
      cancelAnimationFrame(request);
      request = -1; // Keeps a late wake from starting it again
      resize.disconnect();
      document.removeEventListener("visibilitychange", wake);
      scene.traverse((item) => {
        if (item instanceof Mesh || item instanceof LineSegments) {
          item.geometry.dispose();
        }
      });
      letterCache.clear();
      actors.forEach(({ picture }) => picture.dispose());
      reflections.dispose();
      [
        lineMaterial,
        ringMaterial,
        stoneMaterial,
        textMaterial,
        textSideMaterial,
        labelMaterial,
        shadowMaterial,
      ].forEach((material) => material.dispose());
      renderer.dispose();
    },
  };
}
