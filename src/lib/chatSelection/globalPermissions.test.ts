import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetGlobalPermissions,
  loadGlobalPermissions,
} from "./globalPermissions";

const api = (impl: () => Promise<string[]>) => ({
  getPrincipalPermissions: vi.fn(impl),
});

beforeEach(() => forgetGlobalPermissions());

describe("loadGlobalPermissions", () => {
  it("asks once per principal however many callers ask", async () => {
    const source = api(async () => ["SearchDataset"]);
    const answers = await Promise.all([
      loadGlobalPermissions(source, "user-1"),
      loadGlobalPermissions(source, "user-1"),
    ]);
    await loadGlobalPermissions(source, "user-1");

    expect(answers).toEqual([["SearchDataset"], ["SearchDataset"]]);
    expect(source.getPrincipalPermissions).toHaveBeenCalledOnce();
  });

  it("asks again for another principal", async () => {
    const source = api(async () => []);
    await loadGlobalPermissions(source, "user-1");
    await loadGlobalPermissions(source, "user-2");
    expect(source.getPrincipalPermissions).toHaveBeenCalledTimes(2);
  });

  it("resolves a failure to null and asks again next time", async () => {
    const source = api(async () => {
      throw new Error("down");
    });
    await expect(loadGlobalPermissions(source, "user-1")).resolves.toBeNull();

    source.getPrincipalPermissions.mockResolvedValueOnce(["SearchDataset"]);
    await expect(loadGlobalPermissions(source, "user-1")).resolves.toEqual([
      "SearchDataset",
    ]);
    expect(source.getPrincipalPermissions).toHaveBeenCalledTimes(2);
  });

  it("does not ask without a principal", async () => {
    const source = api(async () => ["SearchDataset"]);
    await expect(loadGlobalPermissions(source, null)).resolves.toBeNull();
    expect(source.getPrincipalPermissions).not.toHaveBeenCalled();
  });
});
