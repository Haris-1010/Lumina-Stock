"use client";

import Link from "next/link";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { KeyRound, LogOut } from "lucide-react";
import { useI18n } from "@/components/providers/i18n-provider";
import { signOut } from "@/lib/actions/auth";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

const itemClass =
  "flex w-full cursor-pointer select-none items-center gap-2 rounded-md px-2 py-2 text-sm text-zinc-700 outline-none " +
  "data-[highlighted]:bg-zinc-100 dark:text-zinc-200 dark:data-[highlighted]:bg-zinc-800";

export function UserMenu({ userName, userEmail }: { userName: string; userEmail?: string }) {
  const { t, language } = useI18n();
  const isUr = language === "ur";

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={isUr ? "اکاؤنٹ مینو" : "Account menu"}
          title={userName}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:ring-offset-zinc-950"
        >
          {initials(userName)}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className="z-50 w-60 rounded-lg border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-800 dark:bg-zinc-950"
        >
          <div className="px-2 py-2">
            <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{userName}</p>
            {userEmail && <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{userEmail}</p>}
          </div>
          <DropdownMenu.Separator className="my-1 h-px bg-zinc-200 dark:bg-zinc-800" />
          <DropdownMenu.Item asChild className={itemClass}>
            <Link href="/account/password">
              <KeyRound className="h-4 w-4" />
              {isUr ? "پاس ورڈ تبدیل کریں" : "Change Password"}
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item className={itemClass} onSelect={() => void signOut()}>
            <LogOut className="h-4 w-4" />
            {t("header.signOut")}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
