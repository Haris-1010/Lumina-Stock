import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PasswordSettings } from "@/components/settings/password-settings";
import { getCurrentUser } from "@/lib/auth";
import { getServerLanguage } from "@/lib/i18n-server";
import { redirect } from "next/navigation";

// Open to every signed-in user (cashiers and other employees too), unlike /settings,
// which needs the Settings page permission. Reached from the user menu in the header.
export default async function ChangePasswordPage() {
  const [user, language] = await Promise.all([getCurrentUser(), getServerLanguage()]);
  if (!user) redirect("/sign-in");
  const isUr = language === "ur";

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
          {isUr ? "پاس ورڈ تبدیل کریں" : "Change Password"}
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          {isUr ? "اپنے اکاؤنٹ کا پاس ورڈ تبدیل کریں۔" : "Change the password of your own account."}
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{user.name}</CardTitle>
          <CardDescription>
            {isUr
              ? `آپ ${user.email} سے سائن اِن ہیں۔ تبدیلی کے لیے موجودہ پاس ورڈ ضروری ہے۔`
              : `You are signed in as ${user.email}. Your current password is needed to change it.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PasswordSettings language={language} />
        </CardContent>
      </Card>
    </div>
  );
}
