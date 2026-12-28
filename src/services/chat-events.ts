import type { Preview } from "@/lib/chat";
import { runCommands, subscribe } from "@/services/board-store";
import type { GameState, Place, SavedItem, SavedNote } from "@/services/chat-store";

/** One channel for every team. Servers pass on only what the people connected to them may see. */
const CHANNEL = "timewise-chat";

/** What servers tell each other, so people connected to different ones can still talk. */
export type ChatEvent = { source: string; teamId: string } & (
  | ({ type: "item"; id: string; item: SavedItem } & Pick<Place, "pair">)
  | ({ type: "note"; id: string; note: SavedNote | null; preview?: Preview } & Pick<Place, "pair">)
  | ({ type: "typing"; memberId: string } & Pick<Place, "pair">)
  | ({ type: "game"; state: GameState | null } & Pick<Place, "pair">)
  | { type: "gone"; memberId: string }
);

export const publishEvent = (event: ChatEvent) =>
  runCommands([["PUBLISH", CHANNEL, JSON.stringify(event)]]);

/** Closes the chat of someone who is no longer in the team. */
export const announceRemoval = (teamId: string, memberId: string) =>
  publishEvent({ source: "", teamId, type: "gone", memberId }).catch(() => {
    // They're out already. An open chat of theirs closes within minutes by itself.
  });

export function listenForEvents(
  signal: AbortSignal,
  onReady: () => void,
  onEvent: (event: ChatEvent) => void
) {
  return subscribe(CHANNEL, {
    signal,
    onReady,
    onMessage: (message) => {
      try {
        onEvent(JSON.parse(message));
      } catch {
        // Not one of ours
      }
    },
  });
}
