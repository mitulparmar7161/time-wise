"use client";

import { useEffect, useRef } from "react";

import { ToastAction } from "@/components/ui/toast";
import type { useTeamBoard } from "@/hooks/use-team-board";
import { useToast } from "@/hooks/use-toast";
import { IS_CHAT_SHOWN, Notice, TEAM_CHAT } from "@/lib/chat";
import { ring } from "@/lib/chat-sound";

const CHAT_LINK = /^#chat=([\w-]+)\.([\w-]+)$/;

/** What the service worker in public/sw.js says to open pages. */
type WorkerMessage =
  | { type: "chat-notice"; notice: Notice; isLooking: boolean }
  | { type: "open-chat"; teamId: string; chat: string }
  | { type: "ring"; before: number };

/**
 * Counts unread chat messages in all your teams, and says so when more arrive. With notifications
 * on that's right away. Without them it's when the board is refreshed.
 */
export function useChatNotices(
  board: ReturnType<typeof useTeamBoard>,
  isChatOpen: boolean,
  /** `chat` is null when it isn't known who wrote. */
  onOpen: (teamId: string, chat: string | null) => void
) {
  const { toast } = useToast();
  const { team, teams, unread } = board;
  const seen = useRef<Record<string, number> | null>(null);
  const latest = useRef({ board, isChatOpen, onOpen });
  latest.current = { board, isChatOpen, onOpen };

  const announce = (title: string, description: string, teamId: string, chat: string | null) => {
    void ring();
    toast({
      title,
      description,
      action: (
        <ToastAction altText="Open the chat" onClick={() => latest.current.onOpen(teamId, chat)}>
          Open chat
        </ToastAction>
      ),
    });
  };

  useEffect(() => {
    if (!team || !IS_CHAT_SHOWN) {
      seen.current = null;
      return;
    }
    const before = seen.current;
    seen.current = unread;
    // What was already waiting when you arrived is only counted on the button
    if (!before || isChatOpen) return;

    const news = teams.find(({ id }) => (unread[id] ?? 0) > (before[id] ?? 0));
    if (!news) return;
    const count = unread[news.id] - (before[news.id] ?? 0);
    const title = count === 1 ? "New message" : `${count} new messages`;
    announce(title, `In ${news.name}`, news.id, null);
    // Only when the counts change
  }, [unread]);

  useEffect(() => {
    if (!IS_CHAT_SHOWN || !("serviceWorker" in navigator)) return;
    const receive = ({ data, ports }: MessageEvent<WorkerMessage>) => {
      const { board, isChatOpen, onOpen } = latest.current;
      if (data?.type === "ring") {
        if (Date.now() < data.before) void ring().then((isDone) => ports[0].postMessage(isDone));
        return;
      }
      if (data?.type === "open-chat") return onOpen(data.teamId, data.chat);
      if (data?.type !== "chat-notice") return;
      const { teamId, teamName, chat, name, text } = data.notice;
      // An open chat counts for itself
      if (!board.team || (isChatOpen && teamId === board.team.id)) return;
      const count = (board.unread[teamId] ?? 0) + 1;
      // Announced here, with what it says
      if (seen.current) seen.current = { ...seen.current, [teamId]: count };
      board.setUnread(teamId, count);
      if (!data.isLooking || isChatOpen) return;
      announce(chat === TEAM_CHAT ? `${name} in ${teamName}` : name, text, teamId, chat);
    };
    navigator.serviceWorker.addEventListener("message", receive);
    navigator.serviceWorker.startMessages();
    return () => navigator.serviceWorker.removeEventListener("message", receive);
  }, []);

  // From a notification that was clicked while TimeWise was closed
  const isIn = team !== null;
  useEffect(() => {
    const { hash, pathname, search } = window.location;
    const [, teamId, chat] = CHAT_LINK.exec(hash) ?? [];
    if (!IS_CHAT_SHOWN || !isIn || !chat) return;
    window.history.replaceState(null, "", pathname + search);
    latest.current.onOpen(teamId, chat);
  }, [isIn]);

  const total = IS_CHAT_SHOWN ? Object.values(unread).reduce((sum, count) => sum + count, 0) : 0;
  useEffect(() => {
    document.title = total ? `(${total}) TimeWise` : "TimeWise";
  }, [total]);
  return total;
}
