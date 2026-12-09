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

export function forgetGlobalPermissions(): void {
  answers.clear();
}
