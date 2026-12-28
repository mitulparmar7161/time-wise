"use client";

import { useEffect, useRef } from "react";

import { ChatList, Count } from "@/components/features/chat-list";
import { Conversation } from "@/components/features/chat-messages";
import { ChatSettings } from "@/components/features/chat-settings";
import { FeatureButton } from "@/components/features/header-buttons";
import { SidePanel } from "@/components/features/side-panel";
import type { Board } from "@/components/features/team-board";
import { Icons } from "@/components/ui/icons";
import { useChat } from "@/hooks/use-chat";
import { useMediaQuery } from "@/hooks/use-media-query";
import { closeNotification, useNotifications } from "@/hooks/use-notifications";
import { TEAM_CHAT } from "@/lib/chat";

/** Header button. */
export function ChatButton({
  board,
  unread,
  onClick,
}: {
  board: Board;
  unread: number;
  onClick: () => void;
}) {
  if (board.status === "loading" || board.status === "disabled") return null;
  return (
    <FeatureButton
      icon={Icons.MessageCircle}
      label="Chat"
      aria-label={unread ? `Chat, ${unread} unread` : "Chat"}
      data-tour="chat"
      onClick={onClick}
    >
      <Count count={unread} />
    </FeatureButton>
  );
}

export interface ChatTarget {
  teamId: string;
  chat: string;
}

/** Your team's chat, and one with each person in it. Connected only while it's open. */
export function ChatPanel({
  board,
  open,
  onOpenChange,
  target,
  onTargetShown,
}: {
  board: Board;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The chat to open first, for example from a notification. */
  target: ChatTarget | null;
  onTargetShown: () => void;
}) {
  const { team, setUnread, refresh, you } = board;
  const teamId = team?.id ?? null;
  const chat = useChat(teamId, open);
  const { viewing, choose } = chat;
  const notifications = useNotifications(you?.key ?? null);
  const drafts = useRef(new Map<string, string>());
  useEffect(() => drafts.current.clear(), [teamId]);

  // Beside each other when there's room. Otherwise the list comes first, and then one chat.
  const isWide = useMediaQuery("(min-width: 1024px)");
  useEffect(() => {
    if (!open || !teamId) return;
    if (target) {
      if (target.teamId === teamId) choose(target.chat);
      onTargetShown();
    } else if (isWide && viewing === null) choose(TEAM_CHAT);
  }, [open, teamId, target, isWide, viewing, choose, onTargetShown]);

  useEffect(() => {
    if (open && teamId && viewing) void closeNotification(teamId, viewing);
  }, [open, teamId, viewing]);

  // The board counts again every few minutes. Until then the header goes by what the chat knows.
  const unread = Object.values(chat.unread).reduce((sum, count) => sum + count, 0);
  const isLoaded = chat.connection === "on";
  useEffect(() => {
    if (team && isLoaded) setUnread(team.id, unread);
  }, [team, isLoaded, unread, setUnread]);

  // The dashboard says which team you're no longer in, and how to get back
  const isOut = chat.connection === "out";
  useEffect(() => {
    if (isOut) void refresh().then(() => onOpenChange(false));
    // Only once, when it happens
  }, [isOut]);

  if (!team) return null;
  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen && !isWide) choose(null); // Next time it starts with the list again
    onOpenChange(isOpen);
  };

  return (
    <SidePanel
      open={open}
      onOpenChange={handleOpenChange}
      title={`${team.name} chat`}
      isFilled
      actions={<ChatSettings notifications={notifications} />}
    >
      {isOut ? (
        <p className="py-8 text-center text-muted-foreground">
          You&apos;re no longer in this team, so its chat is closed.
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 gap-4">
          {(isWide || !viewing) && (
            <ChatList
              chat={chat}
              board={board}
              notifications={notifications}
              className={isWide ? "w-[17rem] flex-none border-r pr-4" : "flex-1"}
            />
          )}
          {viewing && (
            <Conversation
              key={viewing}
              chat={chat}
              viewing={viewing}
              board={board}
              drafts={drafts}
              onBack={isWide ? undefined : () => choose(null)}
            />
          )}
        </div>
      )}
    </SidePanel>
  );
}
