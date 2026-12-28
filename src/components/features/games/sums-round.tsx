"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { RoundProps } from "@/components/features/games/game-card";
import { Button } from "@/components/ui/button";
import { createRandom, SUMS_MS } from "@/lib/games";

const MOST_SUMS = 60;

function createSums(seed: number) {
  const random = createRandom(seed);
  const pick = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  return Array.from({ length: MOST_SUMS }, () => {
    const type = random();
    if (type < 0.4) {
      const [a, b] = [pick(5, 49), pick(5, 49)];
      return { question: `${a} + ${b}`, answer: a + b };
    }
    if (type < 0.7) {
      const [a, b] = [pick(5, 30), pick(5, 30)];
      return { question: `${a + b} − ${a}`, answer: b };
    }
    const [a, b] = [pick(3, 9), pick(3, 9)];
    return { question: `${a} × ${b}`, answer: a * b };
  });
}

/** As many sums as you can in 20 seconds. The next one comes as soon as an answer is right. */
export function SumsRound({ round, startsAt, onDone }: RoundProps) {
  const sums = useMemo(() => createSums(round.seed ?? 0), [round.seed]);
  const [at, setAt] = useState(0);
  const [right, setRight] = useState(0);
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const latest = useRef({ right, onDone });
  latest.current = { right, onDone };

  useEffect(() => {
    field.current?.focus();
    const left = Math.max(0, startsAt + SUMS_MS - performance.now());
    bar.current?.animate([{ transform: `scaleX(${left / SUMS_MS})` }, { transform: "scaleX(0)" }], {
      duration: left,
      fill: "forwards",
    });
    const timeout = setTimeout(() => latest.current.onDone(latest.current.right), left);
    return () => clearTimeout(timeout);
  }, [startsAt]);

  const { question, answer } = sums[at % sums.length];
  const next = () => {
    setAt(at + 1);
    setTyped("");
    field.current?.focus();
  };

  return (
    <div className="space-y-3">
      <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
        <span ref={bar} className="block h-full origin-left bg-sand" />
      </span>
      <div className="flex items-center gap-3">
        <p className="flex-none text-3xl font-bold tabular-nums">{question}</p>
        <span className="text-3xl">=</span>
        <input
          ref={field}
          value={typed}
          inputMode="numeric"
          autoComplete="off"
          aria-label={`${question} is`}
          onChange={(event) => {
            const value = event.target.value.replace(/\D/g, "").slice(0, 3);
            if (Number(value) !== answer || !value) return setTyped(value);
            setRight(right + 1);
            next();
          }}
          className="h-12 w-0 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 text-2xl font-bold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span role="status" className="font-semibold tabular-nums">
          {right} right
        </span>
        <Button type="button" size="sm" variant="outline" onClick={next}>
          Skip
        </Button>
      </div>
    </div>
  );
}
