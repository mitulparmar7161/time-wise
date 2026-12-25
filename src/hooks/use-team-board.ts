"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  BoardResult,
  joinBoardAction,
  JoinResult,
  leaveBoardAction,
  saveLookAction,
  syncBoardAction,
} from "@/app/team-board-actions";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { DEFAULT_LOOK, SandLook } from "@/lib/sand-look";
import type { BoardMember, BoardUpdate } from "@/lib/team-board";

const REFRESH_MS = 2 * 60_000;
// Your card's time stays fresh while TimeWise is open, without a write on every refresh
const RESEND_MS = 10 * 60_000;
// Set until the person has answered the notice that they were added
const NOTICE_KEY = "timewise_board_notice";
const HIDDEN_KEY = "timewise_board_hidden";
const LOOK_KEY = "timewise_sand_look";

export type TeamBoardStatus = "loading" | "disabled" | "out" | "in" | "error";

/**
 * Pass null while there is nothing to share, for example before the first punch.
 * With `isSyncConnected` the person is added to the board without asking for a code or a click.
 */
export function useTeamBoard(update: BoardUpdate | null, isSyncConnected: boolean) {
  const [status, setStatus] = useState<TeamBoardStatus>("loading");
  const [members, setMembers] = useState<BoardMember[]>([]);
  const [acceptsCode, setAcceptsCode] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [hidden, setHidden] = useLocalStorage<string[]>(HIDDEN_KEY, []);
  const [showsNotice, setShowsNotice] = useState(false);
  // The board's copy counts once joined, so colours are the same on every device
  const [localLook, setLocalLook] = useLocalStorage<SandLook | null>(LOOK_KEY, null);
  const [unsavedLook, setUnsavedLook] = useState<SandLook | null>(null);
  const isJoined = useRef(false);
  const hasTriedAutoJoin = useRef(false);
  const lastSent = useRef({ key: "", at: 0 });
  // Bumped on join and leave, so a refresh already in flight can't undo them.
  const generation = useRef(0);

  const updateKey = JSON.stringify(update);
  const latest = useRef({ update, updateKey, localLook });
  latest.current = { update, updateKey, localLook };

  const apply = useCallback((result: BoardResult) => {
    if (result.status === "in") {
      isJoined.current = true;
      setMembers(result.members);
      setInviteCode(result.inviteCode);
      setStatus("in");
    } else if (result.status === "error") {
      // Keep showing the last board we have. Before joining there is nothing to warn about.
      setStatus(isJoined.current ? "error" : "out");
    } else {
      isJoined.current = false;
      setMembers([]);
      if (result.status === "out") setAcceptsCode(result.acceptsCode);
      setStatus(result.status);
    }
  }, []);

  const refresh = useCallback(async () => {
    const startedIn = generation.current;
    const { update, updateKey } = latest.current;
    const { key, at } = lastSent.current;
    const isDue = update !== null && (key !== updateKey || Date.now() - at > RESEND_MS);

    const result = await syncBoardAction(isDue ? update : null).catch(() => ({
      status: "error" as const,
    }));
    if (startedIn !== generation.current) return;
    if (isDue && result.status === "in") lastSent.current = { key: updateKey, at: Date.now() };
    apply(result);
  }, [apply]);

  useEffect(() => {
    void refresh();
    const refreshIfNeeded = () => {
      if (isJoined.current && document.visibilityState === "visible") void refresh();
    };
    const interval = setInterval(refreshIfNeeded, REFRESH_MS);
    document.addEventListener("visibilitychange", refreshIfNeeded);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshIfNeeded);
    };
  }, [refresh]);

  // Share a new status soon after it changes
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (isJoined.current && lastSent.current.key !== updateKey) void refresh();
    }, 500);
    return () => clearTimeout(timeout);
  }, [updateKey, refresh]);

  const join = useCallback(
    async (input: {
      name?: string;
      code?: string;
      isAutomatic?: boolean;
    }): Promise<JoinResult["status"]> => {
      const { update, updateKey, localLook: look } = latest.current;
      const result = await joinBoardAction({ ...input, look }, update).catch(() => ({
        status: "error" as const,
      }));
      if (result.status === "in") {
        generation.current += 1;
        lastSent.current = { key: updateKey, at: Date.now() };
        apply(result);
      }
      return result.status;
    },
    [apply]
  );

  useEffect(() => setShowsNotice(localStorage.getItem(NOTICE_KEY) !== null), []);

  useEffect(() => {
    if (!isSyncConnected || status !== "out" || hasTriedAutoJoin.current) return;
    hasTriedAutoJoin.current = true;
    void join({ isAutomatic: true }).then((result) => {
      if (result !== "in") return;
      localStorage.setItem(NOTICE_KEY, "true");
      setShowsNotice(true);
    });
  }, [isSyncConnected, status, join]);

  // Waits for a pause, because dragging in the colour picker changes it many times
  useEffect(() => {
    if (!unsavedLook || status !== "in") return;
    const timeout = setTimeout(async () => {
      const result = await saveLookAction(unsavedLook).catch(() => ({ status: "error" as const }));
      if (result.status !== "in") return; // Tried again with the next change or after an outage
      generation.current += 1;
      apply(result);
      setUnsavedLook((look) => (look === unsavedLook ? null : look));
    }, 600);
    return () => clearTimeout(timeout);
  }, [unsavedLook, status, apply]);

  const setLook = (look: SandLook) => {
    setLocalLook(look);
    setUnsavedLook(look);
  };

  const you = members.find((member) => member.isYou);

  /** Only changes your own dashboard. */
  const toggleHidden = (key: string) =>
    setHidden((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));

  const dismissNotice = () => {
    localStorage.removeItem(NOTICE_KEY);
    setShowsNotice(false);
  };

  const leave = async (): Promise<boolean> => {
    generation.current += 1;
    const hasLeft = await leaveBoardAction().catch(() => false);
    if (hasLeft) {
      dismissNotice();
      hasTriedAutoJoin.current = true;
      isJoined.current = false;
      lastSent.current = { key: "", at: 0 };
      setMembers([]);
      setStatus("out");
      void refresh(); // Picks up whether codes are accepted
    }
    return hasLeft;
  };

  return {
    status,
    members,
    you,
    look: unsavedLook ?? you?.look ?? localLook ?? DEFAULT_LOOK,
    setLook,
    acceptsCode,
    inviteCode,
    hidden,
    toggleHidden,
    showsNotice: showsNotice && (status === "in" || status === "error"),
    dismissNotice,
    join,
    leave,
  };
}
