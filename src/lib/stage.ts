/**
 * The 3D stage: a moving sand picture on a pedestal, with a time and its name on the pedestal's
 * face. Sand falls as the day passes, in step with how much is done, and stops during a break.
 * Loaded on demand, because three.js is large.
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

export interface StageState {
  /** 0 to 1 */
  progress: number;
  isPaused: boolean;
  /** Another time of day is being looked at. */
  isPreview: boolean;
  /** On the stand of the picture. */
  name: string;
  /** Gives everyone their own mountains. */
  seed: string;
  look: SandLook;
  /** On the face of the pedestal. The font only has digits, capitals, colons and apostrophes. */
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
 * smaller than the canvas, so the room can fill the page behind the text.
 */
export function startStage(
  canvas: HTMLCanvasElement,
  space: HTMLElement,
  getState: () => StageState,
  onAnchors: (anchors: StageAnchors) => void
) {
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

  const lineMaterial = new LineBasicMaterial();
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

  scene.add(new LineSegments(buildRoom(), lineMaterial));
  const pedestal = new Mesh(
    new CylinderGeometry(PEDESTAL.radius, PEDESTAL.radius, PEDESTAL.height, 128),
    stoneMaterial
  );
  pedestal.position.y = -PEDESTAL.height / 2;
  const ring = new LineSegments(
    new EdgesGeometry(new CircleGeometry(PEDESTAL.radius - 0.12, 128)),
    ringMaterial
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.004;
  const shadow = new Mesh(new CircleGeometry(1, 64), shadowMaterial);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.006;
  shadow.scale.set(1.36, 0.62, 1);
  shadow.rotation.z = TURN;
  scene.add(pedestal, ring, shadow);

  const place = new Group();
  place.scale.setScalar(SCALE);
  place.position.y = PICTURE_HEIGHT;
  scene.add(place);
  let picture: SandPicture | null = null;
  let pictureSeed = "";
  /** Starts a little earlier in the day, so some sand falls straight away. */
  const showPicture = (seed: string, progress: number) => {
    picture?.dispose();
    picture?.group.removeFromParent();
    const from = isStill() ? progress : Math.max(0, progress - 0.016);
    picture = createSandPicture({
      seed: seedFrom(seed),
      progress: from,
      grain: GRAIN,
      reflections: reflections.texture,
    });
    picture.group.rotation.y = TURN;
    place.add(picture.group);
    pictureSeed = seed;
    return picture;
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

  const applyColors = ({ look, name }: StageState) => {
    const style = getComputedStyle(canvas);
    const raw = (color: string) =>
      (color.match(/[\d.]+/g) ?? ["0", "0", "0"]).slice(0, 3).map((part) => Number(part) / 255);
    const ink = new Color().setStyle(style.color);
    const page = new Color().setStyle(style.backgroundColor);
    const isDark = page.getHSL({ h: 0, s: 0, l: 0 }).l < 0.5;
    if (picture) {
      picture.uniforms.uInk.value.fromArray(raw(style.color));
      const { text, glow: power } = picture.setLook(look, isDark);
      picture.setName(name, text, style.fontFamily);
      lampPower = power;
    }
    ringMaterial.color.setStyle(style.borderTopColor);
    lineMaterial.color.copy(ringMaterial.color).lerp(page, 0.3);
    labelMaterial.color.copy(ink).lerp(page, 0.15);
    lamp.color.set(look.color);
    lamp.color.multiplyScalar(1 / Math.max(lamp.color.r, lamp.color.g, lamp.color.b, 0.05));
    textMaterial.color.copy(ink);
    textSideMaterial.color.copy(ink).lerp(page, isDark ? 0.72 : 0.2);
    stoneMaterial.color.copy(page).lerp(ink, isDark ? 0.022 : 0.16);
  };

  /** Fits the scene into the space, wherever that is on the canvas. */
  const applySize = () => {
    const { width, height, left, top } = canvas.getBoundingClientRect();
    const target = space.getBoundingClientRect();
    if (!width || !height || !target.width || !target.height) return false;

    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    const scale = Math.min((target.width * 1.08) / FRAME.width, target.height / FRAME.height);
    camera.fov = (2 * Math.atan(height / (2 * DISTANCE * scale)) * 180) / Math.PI;
    camera.aspect = width / height;
    camera.setViewOffset(
      width,
      height,
      width / 2 - (target.left - left + target.width / 2),
      height / 2 - (target.top - top + target.height / 2),
      width,
      height
    );
    if (picture) {
      picture.uniforms.uPixels.value = ratio * SCALE * DISTANCE * scale;
    }
    return true;
  };

  /** Tells the page where to put its notes, and where the ring can be grabbed. */
  const reportAnchors = () => {
    const canvasBox = canvas.getBoundingClientRect();
    const box = space.getBoundingClientRect();
    const locate = (x: number, y: number) => {
      const point = place.localToWorld(new Vector3(x, y, 0)).project(camera);
      return {
        x: Math.round(((point.x + 1) / 2) * canvasBox.width + canvasBox.left - box.left),
        y: Math.round(((1 - point.y) / 2) * canvasBox.height + canvasBox.top - box.top),
      };
    };
    const middle = locate(0, 0);
    const side = locate(PICTURE.ring, 0).x;
    const anchors = {
      side: side + 8,
      top: locate(0, 0.45).y,
      bottom: locate(0, -0.5).y,
      middle,
      radius: side - middle.x,
      fingertip: Math.max(8, locate(FINGER, 0).x - middle.x),
    };
    const key = JSON.stringify(anchors);
    if (key === anchorsKey) return;
    anchorsKey = key;
    onAnchors(anchors);
  };

  const draw = () => {
    const state = getState();
    if (state.label !== shownLabel) {
      layText(label, state.label, LABEL, [labelMaterial, textSideMaterial]);
      shownLabel = state.label;
    }
    if (state.text !== shownText) {
      layText(words, state.text, TEXT, [textMaterial, textSideMaterial]);
      shownText = state.text;
    }
    applyColors(state);
    if (!applySize()) return;
    renderer.render(scene, camera);
    reportAnchors();
  };

  const frame = (now: number) => {
    request = 0;
    if (document.hidden) return;
    const state = getState();
    const isNew = !picture || state.seed !== pictureSeed;
    const { world, drops, uniforms, refresh, measureFloors } =
      picture && !isNew ? picture : showPicture(state.seed, state.progress);
    const isLampMoving = lamp.position.distanceTo(lampTo) > 0.01 || Math.abs(glow - glowTo) > 0.01;
    const wasMoving = !world.isAsleep;
    const isCalm = !wasMoving && !isLampMoving;
    if (now - last < (isCalm ? CALM_FRAME_MS : FRAME_MS)) return wake();
    const elapsed = Math.min(0.05, (now - last) / 1000);
    last = now;

    world.setProgress(state.progress, state.isPreview, isStill());
    world.step(elapsed);
    if (wasMoving || !world.isAsleep) refresh();
    if (wasMoving && world.angle === 0) measureFloors();

    lamp.position.lerp(lampTo, isLampMoving ? Math.min(1, elapsed * LAMP.follow) : 1);
    glow = isLampMoving ? glow + (glowTo - glow) * Math.min(1, elapsed * LAMP.fade) : glowTo;
    lamp.intensity = glow * lampPower;
    sun.intensity = SUN.power * (1 - SUN.dim * glow);
    sky.intensity = SKY.power * (1 - SKY.dim * glow);

    // The thin streams stop on a break, after the day is done, and while it's being played with
    const isRunning = !state.isPaused && !state.isPreview && state.progress < 0.999 && !isStill();
    drops.visible = isRunning && world.angle === 0;
    if (isRunning) uniforms.uTime.value = time += elapsed;

    draw();
    if (isRunning || !world.isAsleep || isLampMoving) wake();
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
  document.addEventListener("visibilitychange", wake);
  wake();

  return {
    wake,
    /** A point in the window, measured on the glass. */
    locateOnGlass: (clientX: number, clientY: number) =>
      place.worldToLocal(locate(clientX, clientY, 0)),
    /** Turns the ring to an angle, or lets go of it. */
    hold: (angle: number | null) => {
      picture?.world.hold(angle);
      wake();
    },
    /** How far the ring has been turned. */
    getAngle: () => picture?.world.angle ?? 0,
    /** Turns it over once: 1 to the left, -1 to the right. */
    turnOver: (way: 1 | -1) => {
      picture?.world.turnOver(way);
      wake();
    },
    /** Moves a finger through the sand, or lifts it. */
    touch: (at: { x: number; y: number } | null) => {
      picture?.world.touch(at);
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
      picture?.dispose();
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
