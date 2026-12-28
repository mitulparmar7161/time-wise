import { Button } from "@/components/ui/button";
import type { ChatItem } from "@/lib/chat";
import { describeAnswer, GAMES, getScore } from "@/lib/games";
import { cn } from "@/lib/utils";

/** The result of a round, as a message in the chat. */
export function GameResult({
  item: { round, players },
  you,
  onPlayAgain,
}: {
  item: Extract<ChatItem, { kind: "result" }>;
  you: string;
  /** Missing on older results. */
  onPlayAgain?: () => void;
}) {
  const { name, icon } = GAMES[round.kind];
  const [first, second] = players;
  const best = first ? getScore(round, first.answer) : Infinity;
  const isWon = Number.isFinite(best);
  const isDraw = isWon && second !== undefined && getScore(round, second.answer) === best;
  const winner = first?.key === you ? "You win" : `${first?.name} wins`;

  return (
    <section
      aria-label={`${name}, result`}
      className="mx-auto w-full max-w-sm space-y-3 rounded-2xl border p-4"
    >
      <div>
        <p className="text-sm text-muted-foreground">
          <span aria-hidden>{icon}</span> {name}
        </p>
        <h3 className="font-semibold">
          {!isWon
            ? "Nobody won this one"
            : isDraw
              ? "It's a draw"
              : players.length > 1
                ? `🏆 ${winner}`
                : `${first.key === you ? "You" : first.name}: ${describeAnswer(round, first.answer).score}`}
        </h3>
      </div>
      <ol className="space-y-1 text-sm">
        {players.map(({ key, name, answer }, i) => {
          const { score, detail } = describeAnswer(round, answer);
          const counts = Number.isFinite(getScore(round, answer));
          return (
            <li key={key} className="flex items-baseline gap-2">
              <span className="w-4 flex-none text-muted-foreground">{i + 1}</span>
              <span className={cn("min-w-0 flex-1 truncate", key === you && "font-semibold")}>
                {key === you ? "You" : name}
              </span>
              <span
                className={cn("tabular-nums", counts ? "font-semibold" : "text-muted-foreground")}
              >
                {score}
              </span>
              {detail && (
                <span className="w-16 flex-none text-right tabular-nums text-muted-foreground">
                  {detail}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {onPlayAgain && (
        <Button size="sm" variant="outline" onClick={onPlayAgain}>
          Play again
        </Button>
      )}
    </section>
  );
}
