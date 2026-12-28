"use client";

import { useEffect, useRef } from "react";

const SIZE = 112;
const GRAIN = 2;
const STREAMS = [0.38, 0.52, 0.64];
const COLUMNS = SIZE / GRAIN;
/** Sand piles up to here and no further, so nobody can read the time off it. */
const FULLEST = 0.34;

interface Grain {
  x: number;
  y: number;
  speed: number;
  shade: number;
}

/** A small round picture with falling sand, for the game. */
export function SandFall({ color, isFalling }: { color: string; isFalling: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pile = useRef<number[]>(Array.from({ length: COLUMNS }, () => 4 + Math.random() * 3));
  const grains = useRef<Grain[]>([]);

  useEffect(() => {
    // Drawn without the graphics card, which can need seconds to get ready for a new canvas
    const context = canvas.current?.getContext("2d", { willReadFrequently: true });
    if (!canvas.current || !context) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.current.width = canvas.current.height = SIZE * ratio;
    const isCalm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const drop = (x: number) => {
      const heights = pile.current;
      let column = Math.max(0, Math.min(COLUMNS - 1, Math.floor(x / GRAIN)));
      // Rolls down to the lowest place next to it
      for (let i = 0; i < 8; i++) {
        const next = [column - 1, column + 1].filter((c) => heights[c] < heights[column] - 1);
        if (!next.length) break;
        column = next[Math.floor(Math.random() * next.length)];
      }
      if (heights[column] < SIZE * FULLEST) heights[column] += 1.1;
      else heights[column] -= Math.random() * 6;
    };

    const draw = () => {
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, SIZE, SIZE);
      context.fillStyle = color;
      context.globalAlpha = 1;
      context.fillRect(0, 0, SIZE, SIZE * 0.24);
      pile.current.forEach((height, i) =>
        context.fillRect(i * GRAIN, SIZE - height, GRAIN + 0.5, height)
      );
      for (const { x, y, shade } of grains.current) {
        context.globalAlpha = shade;
        context.fillRect(x, y, GRAIN, GRAIN);
      }
    };

    let frame = 0;
    const step = () => {
      if (isFalling) {
        for (const stream of STREAMS) {
          grains.current.push({
            x: SIZE * stream + (Math.random() - 0.5) * 3,
            y: SIZE * 0.24,
            speed: 1 + Math.random(),
            shade: 0.6 + Math.random() * 0.4,
          });
        }
      }
      grains.current = grains.current.filter((grain) => {
        grain.speed += 0.16;
        grain.y += grain.speed;
        const isDown = grain.y >= SIZE - pile.current[Math.floor(grain.x / GRAIN)];
        if (isDown) drop(grain.x);
        return !isDown;
      });
      draw();
      if (isFalling || grains.current.length) frame = requestAnimationFrame(step);
    };

    if (isCalm) draw();
    else step();
    return () => cancelAnimationFrame(frame);
  }, [color, isFalling]);

  return (
    <canvas
      ref={canvas}
      aria-hidden
      className="h-28 w-28 flex-none rounded-full border-4 border-foreground bg-background"
    />
  );
}
