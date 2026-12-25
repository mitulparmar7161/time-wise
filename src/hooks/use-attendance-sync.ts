"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  connectAttendanceAction,
  ConnectResult,
  disconnectAttendanceAction,
  getTodayAttendanceAction,
} from "@/app/attendance-actions";
import { TodayAttendance, workDateInIndia } from "@/lib/attendance";

const REFRESH_MS = 60_000;

export type AttendanceSyncStatus =
  | "loading"
  | "disabled"
  | "disconnected"
  | "connected"
  | "expired"
  | "error"; // Connected, but the last refresh failed

export function useAttendanceSync() {
  const [status, setStatus] = useState<AttendanceSyncStatus>("loading");
  const [today, setToday] = useState<TodayAttendance | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const isLinked = status === "connected" || status === "error";
  const wasLinked = useRef(false);
  // Bumped on connect and disconnect, so a refresh already in flight can't undo them.
  const generation = useRef(0);

  const showConnected = (data: TodayAttendance | null) => {
    wasLinked.current = true;
    setToday(data);
    setUpdatedAt(new Date());
    setStatus("connected");
  };

  const refresh = useCallback(async () => {
    const startedIn = generation.current;
    const result = await getTodayAttendanceAction().catch(() => ({ status: "error" as const }));
    if (startedIn !== generation.current) return;

    if (result.status === "connected") {
      showConnected(result.today);
    } else if (result.status === "error") {
      setStatus("error"); // Keep showing the last punches we have
    } else {
      // The cookie also disappears when the token runs out
      setStatus(result.status === "disconnected" && wasLinked.current ? "expired" : result.status);
      setToday(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!isLinked) return;
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const interval = setInterval(refreshIfVisible, REFRESH_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [isLinked, refresh]);

  const connect = async (token: string, employeeId?: string): Promise<ConnectResult["status"]> => {
    const result = await connectAttendanceAction(token, employeeId).catch(() => ({
      status: "error" as const,
    }));
    if (result.status === "connected") {
      generation.current += 1;
      showConnected(result.today);
    }
    return result.status;
  };

  const disconnect = async () => {
    generation.current += 1;
    wasLinked.current = false;
    await disconnectAttendanceAction();
    setToday(null);
    setStatus("disconnected");
  };

  return {
    status,
    // Yesterday's punches must not carry over if a refresh fails after midnight
    today: today?.workDate === workDateInIndia() ? today : null,
    updatedAt,
    connect,
    disconnect,
  };
}
