"use client";

import { toast } from "sonner";

export function inviteUrl(code: string) {
  return `${window.location.origin}/join/${code}`;
}

export function inviteText(tripName: string, code: string) {
  return `Join "${tripName}" on TripSplit to plan the route and split costs: ${inviteUrl(code)} (code ${code})`;
}

export async function copyText(text: string, done = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("Couldn't copy. Select the text and copy it manually.");
  }
}

/** Native share sheet on phones; copies the link elsewhere. */
export async function shareInvite(tripName: string, code: string) {
  const url = inviteUrl(code);
  if (navigator.share) {
    try {
      await navigator.share({ title: tripName, text: inviteText(tripName, code), url });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return; // user closed the sheet
    }
  }
  await copyText(url, "Invite link copied");
}

export function whatsappUrl(text: string) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
