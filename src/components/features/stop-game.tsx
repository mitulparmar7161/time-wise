"use client";

import { useEffect, useRef, useState } from "react";

import { SandFall } from "@/components/features/sand-fall";
import { Button } from "@/components/ui/button";
import type { LiveGame } from "@/hooks/use-chat";
import {
  ChatItem,
  CLOCK_HIDES_AFTER_MS,
  formatDistance,
  formatSeconds,
  ROUND_MS,
  TARGET_MS,
} from "@/lib/chat";
import { cn } from "@/lib/utils";

const TARGET = formatSeconds(TARGET_MS);

/** The game of the chat on the screen, from the lobby until everyone has stopped. */
export function StopGame({
  game,
  you,
  color,
  onJoin,
  onLeave,
  onStart,
  onStop,
}: {
  game: LiveGame;
  you: string;
  /** Of your own sand. */
  color: string;
  onJoin: () => void;
  onLeave: () => void;
  onStart: () => void;
  onStop: (ms: number) => void;
}) {
  const isIn = game.players.some(({ key }) => key === you);
  const isAlone = game.players.length === 1;

  return (
    <section
      aria-label="Stop at 10"
      className="flex-none space-y-3 rounded-2xl border bg-popover p-4 text-popover-foreground"
    >
      {game.state === "lobby" || game.startsAt === null ? (
        <>
          <div>
            <h3 className="font-semibold">Stop at 10</h3>
            <p className="text-sm text-muted-foreground">
              Stop the sand at exactly {TARGET} seconds. The clock hides after{" "}
              {CLOCK_HIDES_AFTER_MS / 1000}, and the closest wins.
            </p>
          </div>
          <Players game={game} you={you} />
          <div className="flex flex-wrap items-center gap-2">
            {isIn ? (
              <>
                <Button size="sm" onClick={onStart}>
                  {isAlone ? "Play on your own" : `Start with ${game.players.length}`}
                </Button>
                <Button size="sm" variant="outline" onClick={onLeave}>
                  Leave
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={onJoin}>
                Join
              </Button>
            )}
            {isIn && isAlone && (
              <span className="text-xs text-muted-foreground">Or wait for others to join.</span>
            )}
          </div>
        </>
      ) : isIn ? (
        <Round
          key={game.id}
          startsAt={game.startsAt}
          hasStopped={Boolean(game.players.find(({ key }) => key === you)?.isDone)}
          color={color}
          onStop={onStop}
        >
          <Players game={game} you={you} />
        </Round>
      ) : (
        <>
          <h3 className="font-semibold">A round is being played</h3>
          <Players game={game} you={you} />
        </>
      )}
    </section>
  );
}

function Players({ game, you }: { game: LiveGame; you: string }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Players">
      {game.players.map(({ key, name, isDone }) => (
        <li
          key={key}
          className={cn(
            "max-w-40 truncate rounded-full border px-2.5 py-1 text-xs leading-none",
            isDone && "border-transparent bg-foreground text-background"
          )}
        >
          {key === you ? "You" : name}
          {isDone && " stopped"}
        </li>
      ))}
    </ul>
  );
}

function Round({
  startsAt,
  hasStopped,
  color,
  onStop,
  children,
}: {
  startsAt: number;
  hasStopped: boolean;
  color: string;
  onStop: (ms: number) => void;
  children: React.ReactNode;
}) {
  const clock = useRef<HTMLParagraphElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState<"countdown" | "running" | "over">("countdown");
  const [stoppedAt, setStoppedAt] = useState<number | null>(null);
  const isWaiting = stoppedAt !== null || hasStopped;

  useEffect(() => {
    if (isWaiting) return;
    let frame = 0;
    const draw = () => {
      const ms = performance.now() - startsAt;
      setPhase(ms < 0 ? "countdown" : ms > ROUND_MS ? "over" : "running");
      if (clock.current) {
        clock.current.textContent =
          ms < 0
            ? String(Math.ceil(-ms / 1000))
            : ms < CLOCK_HIDES_AFTER_MS
              ? formatSeconds(ms)
              : ms > ROUND_MS
                ? "Too late"
                : "?.??";
      }
      if (ms <= ROUND_MS) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [startsAt, isWaiting]);

  useEffect(() => {
    if (phase === "running") button.current?.focus();
  }, [phase]);

  const stop = () => {
    const ms = performance.now() - startsAt;
    if (isWaiting || ms < 0 || ms > ROUND_MS) return;
    setStoppedAt(ms);
    onStop(ms);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4">
        <SandFall color={color} isFalling={phase === "running" && !isWaiting} />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">
            {isWaiting
              ? "You stopped at"
              : phase === "countdown"
                ? "Get ready"
                : phase === "over"
                  ? "This round is over"
                  : `Stop at ${TARGET}`}
          </p>
          <p ref={clock} hidden={isWaiting} className="text-5xl font-bold tabular-nums" />
          {isWaiting && (
            <p className="text-5xl font-bold tabular-nums">
              {stoppedAt === null ? "Done" : formatSeconds(stoppedAt)}
            </p>
          )}
          {isWaiting && (
            <p aria-live="polite" className="pt-1 text-sm text-muted-foreground">
              {stoppedAt !== null && `${formatDistance(stoppedAt)}. `}Waiting for the result.
            </p>
          )}
        </div>
      </div>
      {!isWaiting && (
        <Button
          ref={button}
          size="lg"
          disabled={phase !== "running"}
          // On the way down, because letting go comes a tenth of a second later
          onPointerDown={stop}
          onKeyDown={(event) => {
            if (event.key !== " " && event.key !== "Enter") return;
            event.preventDefault();
            if (!event.repeat) stop();
          }}
          onClick={stop}
          className="h-14 w-full touch-manipulation select-none bg-sand text-lg font-bold text-black hover:bg-sand/90"
        >
          Stop
        </Button>
      )}
      {children}
    </div>
  );
}

/** The result of a round, as a message in the chat. */
export function GameResultCard({
  item,
  you,
  onPlayAgain,
}: {
  item: Extract<ChatItem, { kind: "result" }>;
  you: string;
  /** Missing on older results. */
  onPlayAgain?: () => void;
}) {
  const [winner] = item.players;
  const isWon = winner?.ms !== null && winner !== undefined;

  return (
    <section
      aria-label="Stop at 10, result"
      className="mx-auto w-full max-w-sm space-y-3 rounded-2xl border p-4"
    >
      <h3 className="font-semibold">
        {!isWon
          ? "Nobody stopped in time"
          : item.players.length === 1
            ? `${winner.key === you ? "You" : winner.name} stopped at ${formatSeconds(winner.ms ?? 0)}`
            : `🏆 ${winner.key === you ? "You win" : `${winner.name} wins`}`}
      </h3>
      <ol className="space-y-1 text-sm">
        {item.players.map(({ key, name, ms }, i) => (
          <li key={key} className="flex items-baseline gap-2">
            <span className="w-4 flex-none text-muted-foreground">{i + 1}</span>
            <span className={cn("min-w-0 flex-1 truncate", key === you && "font-semibold")}>
              {key === you ? "You" : name}
            </span>
            {ms === null ? (
              <span className="text-muted-foreground">Didn&apos;t stop</span>
            ) : (
              <>
                <span className="font-semibold tabular-nums">{formatSeconds(ms)}</span>
                <span className="w-14 flex-none text-right tabular-nums text-muted-foreground">
                  {formatDistance(ms)}
                </span>
              </>
            )}
          </li>
        ))}
      </ol>
      {onPlayAgain && (
        <Button size="sm" variant="outline" onClick={onPlayAgain}>
          Play again
        </Button>
      )}
    </section>
  );
}
