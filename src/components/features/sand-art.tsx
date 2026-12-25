"use client";

import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";

import type { SandLook } from "@/lib/sand-look";
import { cn } from "@/lib/utils";

/** A teammate's small sand picture, in their own colours and with their name on its stand. */
export function SandArt({
  name,
  seed,
  progress,
  look,
  className,
}: {
  name: string;
  /** Gives everyone their own mountains. */
  seed: string;
  /** 0 to 1 */
  progress: number;
  look: SandLook;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { resolvedTheme } = useTheme();
  // Fine enough to look right, without drawing it again every second
  const step = Math.round(progress * 100) / 100;
  const { color, frame } = look;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      const ratio = Math.max(2, window.devicePixelRatio || 1);
      setSize({
        width: Math.round(canvas.clientWidth * ratio),
        height: Math.round(canvas.clientHeight * ratio),
      });
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let isGone = false;
    if (!size.width) return;
    import("@/lib/mini-picture")
      .then(({ drawMiniPicture }) => {
        if (isGone || !canvasRef.current) return;
        Object.assign(canvasRef.current, size);
        drawMiniPicture(canvasRef.current, {
          seed,
          progress: step,
          look: { color, frame },
          isDark: resolvedTheme === "dark",
        });
      })
      .catch(() => {
        // Their name and clock still show
      });
    return () => {
      isGone = true;
    };
  }, [seed, step, color, frame, size, resolvedTheme]);

  return (
    <div
      className={cn("relative aspect-[9/10] flex-none", className)}
      data-frame={frame ?? "auto"}
      data-sand={color}
    >
      <canvas ref={canvasRef} aria-hidden className="absolute inset-0 h-full w-full" />
      <p
        title={name}
        className="absolute inset-x-[7%] top-[88.5%] -translate-y-1/2 truncate text-center text-[0.65rem] font-semibold leading-tight text-[--frame-text]"
      >
        {name}
      </p>
    </div>
  );
}
