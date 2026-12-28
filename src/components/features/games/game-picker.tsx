"use client";

import { PickerPanel } from "@/components/features/picker-panel";
import { GAME_KINDS, GameKind, GAMES } from "@/lib/games";

export function GamePicker({
  onPick,
  onClose,
}: {
  onPick: (kind: GameKind) => void;
  onClose: () => void;
}) {
  return (
    <PickerPanel label="Pick a game" onClose={onClose}>
      <ul className="grid gap-1 sm:grid-cols-2">
        {GAME_KINDS.map((kind) => {
          const { name, icon, how } = GAMES[kind];
          return (
            <li key={kind}>
              <button
                type="button"
                onClick={() => onPick(kind)}
                className="flex w-full items-start gap-3 rounded-xl p-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span aria-hidden className="text-2xl leading-none">
                  {icon}
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold leading-tight">{name}</span>
                  <span className="block text-sm leading-snug text-muted-foreground">{how}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </PickerPanel>
  );
}
