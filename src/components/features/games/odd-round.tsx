"use client";

import { useMemo, useState } from "react";

import { RoundProps } from "@/components/features/games/game-card";
import { createRandom, ODD_PENALTY_MS, ODD_PUZZLES } from "@/lib/games";
import { cn } from "@/lib/utils";

const COLUMNS = 7;
const PAIRS = [
  ["😀", "😃"],
  ["🙂", "🙃"],
  ["😺", "😸"],
  ["🐭", "🐹"],
  ["🐶", "🐻"],
  ["🍊", "🍑"],
  ["🍎", "🍅"],
  ["🍋", "🍌"],
  ["🌲", "🌳"],
  ["🌕", "🌝"],
  ["🚗", "🚙"],
  ["🕐", "🕑"],
  ["🔒", "🔓"],
  ["📁", "📂"],
  ["🌼", "🌻"],
  ["🐢", "🦎"],
];

/** Six grids, each a little bigger or the same size as the one before. */
function createPuzzles(seed: number) {
  const random = createRandom(seed);
  const pairs = [...PAIRS];
  return Array.from({ length: ODD_PUZZLES }, (_, i) => {
    const [pair] = pairs.splice(Math.floor(random() * pairs.length), 1);
    const [same, odd] = random() < 0.5 ? pair : [pair[1], pair[0]];
    const count = COLUMNS * Math.min(5, 3 + Math.floor(i / 2));
    return { same, odd, count, oddAt: Math.floor(random() * count) };
  });
}

/** Find the one that's different, a few times in a row. */
export function OddRound({ round, onDone }: RoundProps) {
  const puzzles = useMemo(() => createPuzzles(round.seed ?? 0), [round.seed]);
  const [solved, setSolved] = useState(0);
  const [wrong, setWrong] = useState<number[]>([]);
  const [mistakes, setMistakes] = useState(0);
  const { same, odd, count, oddAt } = puzzles[Math.min(solved, puzzles.length - 1)];

  const choose = (at: number) => {
    if (at !== oddAt) {
      setWrong([...wrong, at]);
      setMistakes(mistakes + 1);
      return;
    }
    setWrong([]);
    setSolved(solved + 1);
    if (solved + 1 === puzzles.length) onDone(mistakes);
  };

  return (
    <div className="space-y-2">
      <p className="flex justify-between gap-3 text-sm">
        <span className="font-semibold">Find the odd one out</span>
        <span className="tabular-nums text-muted-foreground">
          {mistakes > 0 && `+${(mistakes * ODD_PENALTY_MS) / 1000}s, `}
          {Math.min(solved + 1, puzzles.length)} of {puzzles.length}
        </span>
      </p>
      <div
        className="mx-auto grid max-w-sm gap-1"
        style={{ gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: count }, (_, at) => (
          <button
            key={`${solved}.${at}`}
            type="button"
            aria-label={at === oddAt ? odd : same}
            disabled={wrong.includes(at)}
            onClick={() => choose(at)}
            className={cn(
              "flex h-9 touch-manipulation select-none items-center justify-center rounded-lg text-2xl leading-none outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
              wrong.includes(at) && "opacity-25"
            )}
          >
            {at === oddAt ? odd : same}
          </button>
        ))}
      </div>
    </div>
  );
}
