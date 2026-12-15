export const readablePrincipalId = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;
