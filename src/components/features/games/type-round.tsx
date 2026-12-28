"use client";

import { useEffect, useRef, useState } from "react";

import { RoundProps } from "@/components/features/games/game-card";
import { createRandom } from "@/lib/games";
import { cn } from "@/lib/utils";

/** Small letters and no signs, so phones aren't slower than keyboards. */
const SENTENCES = [
  "the build is green so do not touch anything",
  "it works on my machine and nowhere else",
  "coffee first and meetings later",
  "who pushed to main on a friday evening",
  "this could have been a short message",
  "the bug was a missing comma all along",
  "please turn it off and on again",
  "five more minutes and then i will test it",
  "the client wants the logo a little bigger",
  "i will fix it right after lunch",
  "nobody knows why this code is still here",
  "the wifi always drops during the demo",
  "one small change broke the whole page",
  "let us circle back after the tea break",
  "my code has no bugs only surprises",
  "the deadline moved but nobody told us",
  "read the error before you ask the team",
  "we do not talk about the old project",
];

/** Copy a sentence as fast as you can. */
export function TypeRound({ round, onDone }: RoundProps) {
  const sentence =
    SENTENCES[Math.floor(createRandom(round.seed ?? 0)() * SENTENCES.length) % SENTENCES.length];
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);

  let right = 0;
  while (right < typed.length && typed[right] === sentence[right]) right += 1;
  const hasMistake = right < typed.length;

  return (
    <div className="space-y-3">
      <p className="select-none text-xl font-medium leading-snug" aria-label={sentence}>
        <span className="text-muted-foreground">{sentence.slice(0, right)}</span>
        <span
          className={cn(
            "rounded-sm",
            hasMistake ? "bg-destructive text-destructive-foreground" : "bg-sand/30"
          )}
        >
          {sentence.slice(right, right + 1)}
        </span>
        {sentence.slice(right + 1)}
      </p>
      <input
        ref={field}
        value={typed}
        aria-label="Copy the sentence"
        aria-invalid={hasMistake}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        onPaste={(event) => event.preventDefault()}
        onDrop={(event) => event.preventDefault()}
        onChange={(event) => {
          const value = event.target.value.toLowerCase().slice(0, sentence.length + 5);
          setTyped(value);
          if (value === sentence) onDone();
        }}
        className={cn(
          "h-12 w-full rounded-xl border border-input bg-background px-3.5 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring",
          hasMistake && "border-destructive"
        )}
      />
    </div>
  );
}
