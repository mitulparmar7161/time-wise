"use client";

import { useEffect, useRef } from "react";

import { ToastAction } from "@/components/ui/toast";
import type { useTeamBoard } from "@/hooks/use-team-board";
import { useToast } from "@/hooks/use-toast";

/** Counts unread chat messages in all your teams, and says so when more arrive. */
export function useUnreadNotice(
  { team, teams, unread, showTeam }: ReturnType<typeof useTeamBoard>,
  isChatOpen: boolean,
  onOpen: () => void
) {
  const { toast } = useToast();
  const seen = useRef<Record<string, number> | null>(null);

  useEffect(() => {
    if (!team) {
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
    const open = async () => {
      if (news.id !== team.id) await showTeam(news.id);
      onOpen();
    };
    toast({
      title: count === 1 ? "New message" : `${count} new messages`,
      description: `In ${news.name}`,
      action: (
        <ToastAction altText="Open the chat" onClick={() => void open()}>
          Open chat
        </ToastAction>
      ),
    });
    // Only when the counts change
  }, [unread]);

  return Object.values(unread).reduce((sum, count) => sum + count, 0);
}
