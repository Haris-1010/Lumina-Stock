import { NextResponse } from "next/server";
import { getCurrentUserWithPermissions } from "@/lib/permissions";
import type { ActionPermissionKey, PagePermissionKey } from "@/lib/permission-definitions";

type Profile = NonNullable<Awaited<ReturnType<typeof getCurrentUserWithPermissions>>>;

type Requirement =
  | { action: ActionPermissionKey; page?: never }
  | { page: PagePermissionKey; action?: never };

/**
 * Session guard for API route handlers. Returns the signed-in user's profile,
 * or a JSON error response (401/403) the route should return as-is.
 * The organization always comes from the session — never from the request.
 */
export async function requireApiSession(
  requirement: Requirement
): Promise<{ profile: Profile; response?: never } | { profile?: never; response: NextResponse }> {
  const profile = await getCurrentUserWithPermissions();
  if (!profile) {
    return { response: NextResponse.json({ error: "Not authenticated." }, { status: 401 }) };
  }

  if (profile.user.organization.status === "SUSPENDED") {
    return {
      response: NextResponse.json({ error: "Organization access is suspended." }, { status: 403 }),
    };
  }

  const allowed = requirement.action
    ? profile.permissions.actions[requirement.action]
    : profile.permissions.pages[requirement.page];

  if (!allowed) {
    return {
      response: NextResponse.json(
        { error: "You do not have permission to perform this action." },
        { status: 403 }
      ),
    };
  }

  return { profile };
}
