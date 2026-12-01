"use client";

import { useState, useTransition } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changeCurrentUserPassword } from "@/lib/actions/profile";

export function PasswordSettings({ language }: { language: string }) {
  const isUr = language === "ur";
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const mismatch = confirmPassword.length > 0 && newPassword !== confirmPassword;

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);
    setError(null);
    if (newPassword !== confirmPassword) {
      setError(isUr ? "نیا پاس ورڈ اور تصدیق ایک جیسے نہیں ہیں۔" : "The new password and the confirmation do not match.");
      return;
    }
    startTransition(async () => {
      const result = await changeCurrentUserPassword({ currentPassword, newPassword });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setFeedback(
        isUr
          ? "پاس ورڈ تبدیل ہوگیا۔ اگلی بار نئے پاس ورڈ سے سائن اِن کریں۔"
          : "Password changed. Use the new password the next time you sign in."
      );
    });
  }

  const type = showPasswords ? "text" : "password";

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="pw-current">{isUr ? "موجودہ پاس ورڈ" : "Current Password"}</Label>
          <Input
            id="pw-current"
            type={type}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pw-new">{isUr ? "نیا پاس ورڈ" : "New Password"}</Label>
          <Input
            id="pw-new"
            type={type}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pw-confirm">{isUr ? "نیا پاس ورڈ دوبارہ" : "Confirm New Password"}</Label>
          <Input
            id="pw-confirm"
            type={type}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
            aria-invalid={mismatch}
          />
        </div>
      </div>

      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        {isUr
          ? "کم از کم 8 حروف، ایک بڑا انگریزی حرف (A-Z) اور ایک نمبر۔"
          : "At least 8 characters, with one capital letter (A-Z) and one number."}
        {mismatch && (
          <span className="ml-2 text-red-600 dark:text-red-400">
            {isUr ? "تصدیق میل نہیں کھاتی۔" : "Confirmation does not match."}
          </span>
        )}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={isPending || !currentPassword || !newPassword || !confirmPassword || mismatch}>
          <KeyRound className="h-4 w-4" />
          {isPending ? (isUr ? "محفوظ ہو رہا ہے..." : "Saving...") : isUr ? "پاس ورڈ تبدیل کریں" : "Change Password"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => setShowPasswords((v) => !v)}>
          {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          {showPasswords ? (isUr ? "چھپائیں" : "Hide") : isUr ? "دکھائیں" : "Show"}
        </Button>
      </div>

      {error && (
        <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}
      {feedback && (
        <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          {feedback}
        </p>
      )}
    </form>
  );
}
