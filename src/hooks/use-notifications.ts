"use client";

import { useCallback, useEffect, useState } from "react";

import { getPushKeyAction, removeDeviceAction, saveDeviceAction } from "@/app/chat-actions";
import { workDateInIndia } from "@/lib/attendance";

/** "blocked" when the browser was told not to allow them, which only its settings can undo. */
export type NotificationStatus = "loading" | "unsupported" | "blocked" | "off" | "on";

/** Whose notifications this browser gets, and the day it last signed up for them. */
const SAVED_KEY = "timewise_notifications";

const isSupported = () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function signUp(): Promise<boolean> {
  const key = await getPushKeyAction();
  if (!key) return false;
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: key };
  const subscription = await pushManager.subscribe(options).catch(async (error) => {
    // One that was made with an older key has to go first
    const outdated = await pushManager.getSubscription();
    if (!outdated) throw error;
    await outdated.unsubscribe();
    return pushManager.subscribe(options);
  });
  return saveDeviceAction(subscription.toJSON());
}

/** Notifications from the browser about new chat messages. `memberKey` is null outside a team. */
export function useNotifications(memberKey: string | null) {
  const [status, setStatus] = useState<NotificationStatus>("loading");
  const [hasFailed, setHasFailed] = useState(false);
  const saved = `${memberKey}:${workDateInIndia()}`;

  // The server forgets browsers that TimeWise isn't used in any more, so sign up again every day
  useEffect(() => {
    if (!isSupported()) return setStatus("unsupported");
    if (Notification.permission === "denied") return setStatus("blocked");
    const before = localStorage.getItem(SAVED_KEY);
    if (!before || Notification.permission !== "granted") return setStatus("off");
    setStatus("on");
    if (!memberKey || before === saved) return;
    void signUp()
      .then((isSaved) => isSaved && localStorage.setItem(SAVED_KEY, saved))
      .catch(() => {}); // Tried again on the next visit
  }, [memberKey, saved]);

  const turnOn = useCallback(async () => {
    setHasFailed(false);
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return setStatus(permission === "denied" ? "blocked" : "off");
    const isSaved = await signUp().catch(() => false);
    if (isSaved) localStorage.setItem(SAVED_KEY, saved);
    setHasFailed(!isSaved);
    setStatus(isSaved ? "on" : "off");
  }, [saved]);

  const turnOff = useCallback(async () => {
    localStorage.removeItem(SAVED_KEY);
    setStatus("off");
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    await subscription.unsubscribe();
    await removeDeviceAction(subscription.endpoint).catch(() => {}); // Found out when sending
  }, []);

  return { status, hasFailed, turnOn, turnOff };
}

/** Takes away the notification of a chat that's now on the screen. */
export async function closeNotification(teamId: string, chat: string) {
  if (!isSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const shown = await registration?.getNotifications({ tag: `${teamId}.${chat}` });
  shown?.forEach((notification) => notification.close());
}
