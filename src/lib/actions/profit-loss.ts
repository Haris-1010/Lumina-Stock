"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import { PIN_SETTING_KEY, clearUnlockCookie, getPinHash, setUnlockCookie } from "@/lib/profit-loss";

type Result = { success?: boolean; error?: string };

const PIN_RULE = /^\d{4,8}$/;

async function currentProfile() {
  const profile = await getCurrentUserWithPermissions();
  if (!profile || !profile.permissions.pages.accounts) return null;
  return profile;
}

/** Open the Profit & Loss page with the PIN (stays open for a while on this browser). */
export async function unlockProfitLoss(pin: string): Promise<Result> {
  const profile = await currentProfile();
  if (!profile) return { error: "You do not have access to Profit & Loss." };
  const organizationId = profile.user.organizationId;
  const hash = await getPinHash(organizationId);
  if (hash === "missing-table") return { error: "The database needs its update first (see the note on this page)." };
  if (!hash) return { error: "No PIN has been set yet." };
  // A small pause makes guessing PINs slow
  await new Promise((resolve) => setTimeout(resolve, 400));
  if (!(await bcrypt.compare(String(pin ?? ""), hash))) return { error: "Wrong PIN." };
  await setUnlockCookie(organizationId, hash);
  revalidatePath("/profit-loss");
  return { success: true };
}

export async function lockProfitLoss(): Promise<Result> {
  await clearUnlockCookie();
  revalidatePath("/profit-loss");
  return { success: true };
}

/** Owner / admin sets the PIN the first time, or changes it (the current PIN is asked for then). */
export async function setProfitLossPin(input: { currentPin?: string; newPin: string }): Promise<Result> {
  const profile = await currentProfile();
  if (!profile) return { error: "You do not have access to Profit & Loss." };
  if (profile.user.role !== "OWNER" && profile.user.role !== "ADMIN") {
    return { error: "Only the owner or an admin can set the Profit & Loss PIN." };
  }
  const newPin = String(input.newPin ?? "").trim();
  if (!PIN_RULE.test(newPin)) return { error: "The PIN must be 4 to 8 digits." };

  const organizationId = profile.user.organizationId;
  const existing = await getPinHash(organizationId);
  if (existing === "missing-table") return { error: "The database needs its update first (see the note on this page)." };
  if (existing && !(await bcrypt.compare(String(input.currentPin ?? ""), existing))) {
    return { error: "The current PIN is wrong." };
  }

  const hash = await bcrypt.hash(newPin, 10);
  await db.organizationSetting.upsert({
    where: { organizationId_key: { organizationId, key: PIN_SETTING_KEY } },
    create: { organizationId, key: PIN_SETTING_KEY, value: { hash } },
    update: { value: { hash } },
  });
  await setUnlockCookie(organizationId, hash);
  revalidatePath("/profit-loss");
  return { success: true };
}
