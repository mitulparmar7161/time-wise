/** Draws small sand pictures, for the team, into ordinary canvases. One renderer does them all. */
import {
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import type { SandLook } from "@/lib/sand-look";
import { seedFrom } from "@/lib/sand-physics";
import { createSandPicture } from "@/lib/sand-picture";

const DISTANCE = 11;
/** What fits in the canvas, which is as wide as it's high times ASPECT. */
const FRAME = { height: 3.02, middle: -0.27 };
export const ASPECT = 0.9;
const GRAIN = 0.015;

function createStudio() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) return null;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const scene = new Scene();
  const environment = new PMREMGenerator(renderer);
  const reflections = environment.fromScene(new RoomEnvironment(), 0.04).texture;
  environment.dispose();
  const sun = new DirectionalLight(0xffffff, 2.1);
  sun.position.set(-3, 5, 6);
  scene.add(sun, new HemisphereLight(0xffffff, 0x999999, 1.5));
  const camera = new PerspectiveCamera(
    (2 * Math.atan(FRAME.height / 2 / DISTANCE) * 180) / Math.PI,
    ASPECT
  );
  camera.position.set(0, FRAME.middle + DISTANCE * 0.16, DISTANCE);
  camera.lookAt(0, FRAME.middle, 0);
  return { canvas, renderer, scene, camera, reflections };
}

let studio: ReturnType<typeof createStudio> | undefined;

/** Fills the canvas. Does nothing without 3D support. */
export function drawMiniPicture(
  target: HTMLCanvasElement,
  {
    seed,
    progress,
    look,
    isDark,
  }: { seed: string; progress: number; look: SandLook; isDark: boolean }
) {
  if (studio === undefined) studio = createStudio();
  const context = target.getContext("2d");
  if (!studio || !context || !target.width) return;

  const { canvas, renderer, scene, camera, reflections } = studio;
  const picture = createSandPicture({ seed: seedFrom(seed), progress, grain: GRAIN, reflections });
  picture.setLook(look, isDark);
  picture.uniforms.uInk.value.setScalar(isDark ? 0.94 : 0.07);
  picture.uniforms.uPixels.value = (target.height * DISTANCE) / FRAME.height;
  picture.group.rotation.y = -0.14;
  scene.add(picture.group);
  renderer.setSize(target.width, target.height, false);
  renderer.render(scene, camera);
  context.clearRect(0, 0, target.width, target.height);
  context.drawImage(canvas, 0, 0);
  picture.group.removeFromParent();
  picture.dispose();
}
