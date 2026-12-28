"use client";

import { useEffect, useRef } from "react";

import { RoundProps } from "@/components/features/games/game-card";
import { SandFall } from "@/components/features/games/sand-fall";
import { Button } from "@/components/ui/button";
import { CLOCK_HIDES_AFTER_MS, formatSeconds, getTargetMs } from "@/lib/games";

/** Stop the falling sand at the number you're given. */
export function StopRound({ round, startsAt, color, onDone }: RoundProps) {
  const clock = useRef<HTMLParagraphElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    button.current?.focus();
    let frame = 0;
    const draw = () => {
      const ms = performance.now() - startsAt;
      const isHidden = ms >= CLOCK_HIDES_AFTER_MS;
      if (clock.current) clock.current.textContent = isHidden ? "?.??" : formatSeconds(ms);
      if (!isHidden) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [startsAt]);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <SandFall color={color} isFalling />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">Stop at {getTargetMs(round) / 1000} seconds</p>
          <p ref={clock} className="text-5xl font-bold tabular-nums" />
        </div>
      </div>
      <Button
        ref={button}
        size="lg"
        // On the way down, because letting go comes a tenth of a second later
        onPointerDown={() => onDone()}
        onKeyDown={(event) => {
          if (event.key !== " " && event.key !== "Enter") return;
          event.preventDefault();
          if (!event.repeat) onDone();
        }}
        onClick={() => onDone()}
        className="h-14 w-full touch-manipulation select-none bg-sand text-lg font-bold text-black hover:bg-sand/90"
      >
        Stop
      </Button>
    </div>
  );
}
