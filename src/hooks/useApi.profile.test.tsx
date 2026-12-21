import { renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useApi } from "./useApi";

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    status: "authenticated",
    data: { accessToken: "one", user: { id: "first" } },
  }),
  getSession: async () => ({ accessToken: "two", user: { id: "second" } }),
}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("does not replay a profile save as another user after a 401", async () => {
  window.__env = { DATAGEMS_API_BASE_URL: "https://gateway.test" };
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ affiliation: "B" }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ affiliation: "A" }));
  vi.stubGlobal("fetch", send);
  const { result } = renderHook(() => useApi());
  await expect(
    result.current.profileApi.save({ affiliation: "A" }, { affiliation: "B" }),
  ).rejects.toMatchObject({ details: { status: 401 } });
  expect(send.mock.calls.map(([, init]) => init.method)).toEqual([
    "GET",
    "POST",
  ]);
});

it("reports preview network failures without logging the ORCID iD", async () => {
  window.__env = { DATAGEMS_API_BASE_URL: "https://gateway.test" };
  const id = "0000-0002-1825-0097";
  const logger = await import("@/lib/logger");
  const errors = vi.spyOn(logger, "logApiError").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  );
  const { result } = renderHook(() => useApi());
  await expect(result.current.profileApi.preview(id)).rejects.toMatchObject({
    kind: "unavailable",
  });
  expect(errors).toHaveBeenCalledOnce();
  expect(JSON.stringify(errors.mock.calls)).not.toContain(id);
});
