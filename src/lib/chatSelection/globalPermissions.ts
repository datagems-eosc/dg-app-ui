import { logWarn } from "@/lib/logger";

interface PrincipalPermissionsApi {
  getPrincipalPermissions(): Promise<string[]>;
}

const ANSWER_LIFETIME_MS = 60_000;

const answers = new Map<
  string,
  { askedAt: number; answer: Promise<string[]> }
>();

function ask(
  api: PrincipalPermissionsApi,
  principalId: string,
): Promise<string[]> {
  const known = answers.get(principalId);
  if (known && Date.now() - known.askedAt <= ANSWER_LIFETIME_MS) {
    return known.answer;
  }
  const answer = Promise.resolve()
    .then(() => api.getPrincipalPermissions())
    .catch((error: unknown) => {
      if (answers.get(principalId)?.answer === answer) {
        answers.delete(principalId);
      }
      logWarn("Global permissions could not be loaded");
      throw error;
    });
  answers.set(principalId, { askedAt: Date.now(), answer });
  return answer;
}

export function loadGlobalPermissionsOrThrow(
  api: PrincipalPermissionsApi,
  principalId: string | null | undefined,
): Promise<string[] | null> {
  if (!principalId) return Promise.resolve(null);
  return ask(api, principalId);
}

export function loadGlobalPermissions(
  api: PrincipalPermissionsApi,
  principalId: string | null | undefined,
): Promise<string[] | null> {
  return loadGlobalPermissionsOrThrow(api, principalId).catch(() => null);
}

export function forgetGlobalPermissions(): void {
  answers.clear();
}
