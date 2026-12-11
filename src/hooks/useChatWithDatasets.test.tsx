import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readChatSelection } from "@/lib/chatSelection/handover";

const push = vi.fn();
const api = { sessionPrincipalId: "user-1" as string | null };

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/hooks/useApi", () => ({ useApi: () => api }));

import { useChatWithDatasets } from "./useChatWithDatasets";

const guid = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const ids = (count: number) => Array.from({ length: count }, (_, i) => guid(i));
const pushedQuery = () => {
  const url: string = push.mock.lastCall?.[0] ?? "";
  return new URLSearchParams(url.slice(url.indexOf("?") + 1));
};

describe("useChatWithDatasets", () => {
  afterEach(() => {
    push.mockClear();
    api.sessionPrincipalId = "user-1";
    window.sessionStorage.clear();
  });

  it("opens Chat with the chosen datasets in the address", () => {
    const { result } = renderHook(() => useChatWithDatasets());
    result.current([guid(1), guid(2)]);
    expect(push).toHaveBeenCalledExactlyOnceWith(
      `/chat?datasets=${guid(1)},${guid(2)}`,
    );
  });

  it("opens plain Chat for an empty selection", () => {
    const { result } = renderHook(() => useChatWithDatasets());
    result.current([]);
    expect(push).toHaveBeenCalledExactlyOnceWith("/chat");
  });

  it("keeps a long selection for the signed-in user only", () => {
    const list = ids(60);
    const { result } = renderHook(() => useChatWithDatasets());
    result.current(list);

    expect(pushedQuery().get("selection")).toBeTruthy();
    expect(readChatSelection(pushedQuery(), "user-1")).toEqual(list);
    expect(readChatSelection(pushedQuery(), "user-2")).toEqual([]);
  });

  it("puts a long selection in the address without a signed-in user", () => {
    api.sessionPrincipalId = null;
    const list = ids(60);
    const { result } = renderHook(() => useChatWithDatasets());
    result.current(list);
    expect(push).toHaveBeenCalledExactlyOnceWith(
      `/chat?datasets=${list.join(",")}`,
    );
  });
});
