"use client";

import { useEffect, useState } from "react";

export type Phase = "countdown" | "running" | "over";

/** Where a round is, by this browser's own `performance.now()` clock. */
export function usePhase(startsAt: number, roundMs: number): Phase {
  const getPhase = () => {
    const ms = performance.now() - startsAt;
    return ms < 0 ? "countdown" : ms > roundMs ? "over" : "running";
  };
  const [phase, setPhase] = useState<Phase>(getPhase);

  useEffect(() => {
    const now = performance.now();
    const timeouts = [startsAt, startsAt + roundMs + 1]
      .filter((at) => at > now)
      .map((at) => setTimeout(() => setPhase(getPhase()), Math.ceil(at - now)));
    return () => timeouts.forEach(clearTimeout);
    // A round never changes, a new one is a new component
  }, []);
  return phase;
}
