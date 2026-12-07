/**
 * The user's global permissions (`/principal/me`), fetched once per signed-in
 * principal and shared by every list and Chat path that checks search (D9).
 * A failed request resolves to `null` (callers fall back to the dataset's own
 * grant) and is not kept, so a later screen asks again.
 */

import { logWarn } from "@/lib/logger";

interface PrincipalPermissionsApi {
  getPrincipalPermissions(): Promise<string[]>;
}

const answers = new Map<string, Promise<string[] | null>>();

export function loadGlobalPermissions(
  api: PrincipalPermissionsApi,
  principalId: string | null | undefined,
): Promise<string[] | null> {
  if (!principalId) return Promise.resolve(null);
  const known = answers.get(principalId);
  if (known) return known;
  const answer = Promise.resolve()
    .then(() => api.getPrincipalPermissions())
    .catch(() => {
      answers.delete(principalId);
      logWarn("Global permissions could not be loaded");
      return null;
    });
  answers.set(principalId, answer);
  return answer;
}

/** Tests only: start from an empty session. */
export function forgetGlobalPermissions(): void {
  answers.clear();
}
