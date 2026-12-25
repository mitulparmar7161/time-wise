"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  connectAttendanceAction,
  ConnectResult,
  disconnectAttendanceAction,
  getSignInUrlAction,
  getTodayAttendanceAction,
} from "@/app/attendance-actions";
import { TodayAttendance, workDateInIndia } from "@/lib/attendance";

const REFRESH_MS = 60_000;
// Set by Disconnect, so the browser extension doesn't connect you again straight away
const PAUSED_KEY = "timewise_sync_paused";

/** Chrome, Edge and the like on a computer. Phones and other browsers can't run the extension. */
const canRunExtensions = () =>
  /Chrome\/\d/.test(navigator.userAgent) && !/Android|Mobile/.test(navigator.userAgent);

export type AttendanceSyncStatus =
  | "loading"
  | "disabled"
  | "disconnected"
  | "connected"
  | "expired"
  | "error"; // Connected, but the last refresh failed

/** The browser extension: missing, ready, working on it, or the reason it couldn't connect. */
export type ExtensionStatus =
  | "missing"
  | "ready"
  | "connecting"
  | ConnectResult["status"]
  | "signed-out";

export function useAttendanceSync() {
  const [status, setStatus] = useState<AttendanceSyncStatus>("loading");
  const [today, setToday] = useState<TodayAttendance | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const isLinked = status === "connected" || status === "error";
  const [extension, setExtension] = useState<ExtensionStatus>("missing");
  const [signInUrl, setSignInUrl] = useState<string | null>(null);
  const [canRunExtension, setCanRunExtension] = useState(true);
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

  useEffect(() => {
    const onReady = () => setExtension((current) => (current === "missing" ? "ready" : current));
    const onResult = (event: Event) => {
      const result = (event as CustomEvent<string>).detail;
      setExtension(
        result === "waiting" || result === "connected" ? "ready" : (result as ExtensionStatus)
      );
      if (result === "connected") {
        localStorage.removeItem(PAUSED_KEY);
        generation.current += 1;
        void refresh();
      }
    };
    document.addEventListener("timewise:extension-ready", onReady);
    document.addEventListener("timewise:extension-result", onResult);
    document.dispatchEvent(new CustomEvent("timewise:extension-ping"));
    return () => {
      document.removeEventListener("timewise:extension-ready", onReady);
      document.removeEventListener("timewise:extension-result", onResult);
    };
  }, [refresh]);

  const isOn = status !== "loading" && status !== "disabled";
  useEffect(() => {
    if (!isOn) return;
    setCanRunExtension(canRunExtensions());
    getSignInUrlAction()
      .then(setSignInUrl)
      .catch(() => {}); // Pasting a token still works
  }, [isOn]);

  // With the extension, connect or renew without asking, unless you chose to disconnect
  const hasExtension = extension !== "missing";
  useEffect(() => {
    const needsToken = status === "disconnected" || status === "expired";
    if (hasExtension && needsToken && !localStorage.getItem(PAUSED_KEY)) {
      document.dispatchEvent(new CustomEvent("timewise:connect"));
    }
  }, [hasExtension, status]);

  const connectWithExtension = () => {
    setExtension("connecting");
    document.dispatchEvent(new CustomEvent("timewise:connect-now"));
  };

  const connect = async (token: string, employeeId?: string): Promise<ConnectResult["status"]> => {
    const result = await connectAttendanceAction(token, employeeId).catch(() => ({
      status: "error" as const,
    }));
    if (result.status === "connected") {
      localStorage.removeItem(PAUSED_KEY);
      generation.current += 1;
      showConnected(result.today);
    }
    return result.status;
  };

  const disconnect = async () => {
    generation.current += 1;
    wasLinked.current = false;
    localStorage.setItem(PAUSED_KEY, "true");
    await disconnectAttendanceAction();
    setToday(null);
    setStatus("disconnected");
  };

  return {
    status,
    // Yesterday's punches must not carry over if a refresh fails after midnight
    today: today?.workDate === workDateInIndia() ? today : null,
    updatedAt,
    extension,
    hasExtension,
    /** False on phones, and in browsers like Firefox and Safari. */
    canRunExtension,
    /** Where to sign in to Resource Management. Null when the extension isn't offered here. */
    signInUrl,
    connect,
    connectWithExtension,
    disconnect,
  };
}
