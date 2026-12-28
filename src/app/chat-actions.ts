"use server";

import { cookies } from "next/headers";

import { isBoardStoreEnabled, PASS_COOKIE, readPass } from "@/services/board-store";
import { getPushKey, parseSubscription, removeDevice, saveDevice } from "@/services/chat-push";

const readMemberId = async () =>
  isBoardStoreEnabled() ? readPass((await cookies()).get(PASS_COOKIE)?.value) : null;

/** What this browser needs to sign up for notifications. Null when you're not in a team. */
export async function getPushKeyAction(): Promise<string | null> {
  return (await readMemberId()) ? getPushKey() : null;
}

/** Sends this person's notifications to this browser too. */
export async function saveDeviceAction(subscription: unknown): Promise<boolean> {
  const [memberId, device] = [await readMemberId(), parseSubscription(subscription)];
  if (!memberId || !device) return false;
  await saveDevice(memberId, device);
  return true;
}

export async function removeDeviceAction(endpoint: unknown): Promise<void> {
  const memberId = await readMemberId();
  if (memberId && typeof endpoint === "string") await removeDevice(memberId, endpoint);
}
