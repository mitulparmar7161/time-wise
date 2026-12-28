"use client";

import { ComponentType, useEffect, useRef, useState } from "react";

import { OddRound } from "@/components/features/games/odd-round";
import { StopRound } from "@/components/features/games/stop-round";
import { SumsRound } from "@/components/features/games/sums-round";
import { TapRound } from "@/components/features/games/tap-round";
import { TypeRound } from "@/components/features/games/type-round";
import { usePhase } from "@/components/features/games/use-phase";
import { Button } from "@/components/ui/button";
import type { LiveGame } from "@/hooks/use-chat";
import {
  Answer,
  describeAnswer,
  GameKind,
  GAMES,
  getRoundMs,
  getTargetMs,
  Round,
} from "@/lib/games";
import { cn } from "@/lib/utils";

export interface RoundProps {
  round: Round;
  /** On this browser's own `performance.now()` clock. */
  startsAt: number;
  /** Of your own sand. */
  color: string;
  /** `points` as in Answer. Only the first time counts. */
  onDone: (points?: number) => void;
}

const ROUNDS: Record<GameKind, ComponentType<RoundProps>> = {
  stop: StopRound,
  tap: TapRound,
  odd: OddRound,
  sums: SumsRound,
  type: TypeRound,
};

/** The game of the chat on the screen, from the lobby until everyone is done. */
export function GameCard({
  game,
  you,
  color,
  onJoin,
  onLeave,
  onStart,
  onAnswer,
}: {
  game: LiveGame;
  you: string;
  /** Of your own sand. */
  color: string;
  onJoin: () => void;
  onLeave: () => void;
  onStart: () => void;
  onAnswer: (answer: NonNullable<Answer>) => void;
}) {
  const isIn = game.players.some(({ key }) => key === you);
  const isAlone = game.players.length === 1;
  const { name, icon, how } = GAMES[game.round.kind];

  return (
    <section
      aria-label={name}
      className="max-h-[70%] flex-none space-y-3 overflow-y-auto rounded-2xl border bg-popover p-4 text-popover-foreground"
    >
      {game.state === "lobby" || game.startsAt === null ? (
        <>
          <div className="flex gap-3">
            <span aria-hidden className="text-3xl leading-none">
              {icon}
            </span>
            <div className="min-w-0">
              <h3 className="font-semibold">{name}</h3>
              <p className="text-sm text-muted-foreground">{how}</p>
            </div>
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
        <PlayedRound
          key={game.id}
          round={game.round}
          startsAt={game.startsAt}
          isDone={Boolean(game.players.find(({ key }) => key === you)?.isDone)}
          color={color}
          onAnswer={onAnswer}
        >
          <Players game={game} you={you} />
        </PlayedRound>
      ) : (
        <>
          <h3 className="font-semibold">A round of {name} is being played</h3>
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
          {isDone && " ✓"}
        </li>
      ))}
    </ul>
  );
}

function PlayedRound({
  round,
  startsAt,
  isDone,
  color,
  onAnswer,
  children,
}: {
  round: Round;
  startsAt: number;
  isDone: boolean;
  color: string;
  onAnswer: (answer: NonNullable<Answer>) => void;
  children: React.ReactNode;
}) {
  const roundMs = getRoundMs(round);
  const phase = usePhase(startsAt, roundMs);
  const [answer, setAnswer] = useState<Answer>(null);
  const hasAnswered = useRef(false);

  const finish = (points = 0) => {
    const ms = performance.now() - startsAt;
    if (hasAnswered.current || ms < 0 || ms > roundMs) return;
    hasAnswered.current = true;
    setAnswer({ ms, points });
    onAnswer({ ms, points });
  };

  const Board = ROUNDS[round.kind];
  const { score, detail } = describeAnswer(
    round,
    answer && { ...answer, ms: Math.round(answer.ms) }
  );
  return (
    <div className="space-y-3">
      {answer || isDone ? (
        <div>
          <p className="text-5xl font-bold tabular-nums">{answer ? score : "Done"}</p>
          <p aria-live="polite" className="pt-1 text-sm text-muted-foreground">
            {answer && detail && `${detail}. `}Waiting for the result.
          </p>
        </div>
      ) : phase === "countdown" ? (
        <Countdown startsAt={startsAt} round={round} />
      ) : phase === "over" ? (
        <p className="text-xl font-bold">Time&apos;s up</p>
      ) : (
        <Board round={round} startsAt={startsAt} color={color} onDone={finish} />
      )}
      {children}
    </div>
  );
}

function Countdown({ startsAt, round }: { startsAt: number; round: Round }) {
  const [left, setLeft] = useState(() => Math.ceil((startsAt - performance.now()) / 1000));
  useEffect(() => {
    const interval = setInterval(
      () => setLeft(Math.ceil((startsAt - performance.now()) / 1000)),
      100
    );
    return () => clearInterval(interval);
  }, [startsAt]);
  return (
    <div>
      <p className="font-semibold">
        {round.kind === "stop"
          ? `Get ready to stop at ${getTargetMs(round) / 1000} seconds`
          : `Get ready for ${GAMES[round.kind].name}`}
      </p>
      <p className="text-5xl font-bold tabular-nums">{Math.max(1, left)}</p>
    </div>
  );
}
