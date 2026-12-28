"use client";

import { useEffect, useRef, useState } from "react";

import { RoundProps } from "@/components/features/games/game-card";
import { getTapDelayMs } from "@/lib/games";
import { cn } from "@/lib/utils";

/** Press the moment it turns orange. */
export function TapRound({ round, startsAt, onDone }: RoundProps) {
  const [isOn, setIsOn] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    button.current?.focus();
    const wait = startsAt + getTapDelayMs(round) - performance.now();
    const timeout = setTimeout(() => setIsOn(true), wait);
    return () => clearTimeout(timeout);
    // A round never changes
  }, []);

  return (
    <button
      ref={button}
      type="button"
      onPointerDown={() => onDone()}
      onKeyDown={(event) => {
        if (event.key !== " " && event.key !== "Enter") return;
        event.preventDefault();
        if (!event.repeat) onDone();
      }}
      onClick={() => onDone()}
      className={cn(
        "flex h-40 w-full touch-manipulation select-none items-center justify-center rounded-xl text-2xl font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        isOn ? "bg-sand text-black" : "bg-muted text-foreground"
      )}
    >
      {isOn ? "Now!" : "Wait for orange…"}
    </button>
  );
}
