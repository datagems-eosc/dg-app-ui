import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test, vi } from "vitest";
import FavoritesPage from "./page";

const { FAVORITE, state } = vi.hoisted(() => {
  const FAVORITE = "0b6f2c1e-4a7d-4e59-8b3c-2d9e1f7a6c01";
  return { FAVORITE, state: { favoriteDatasets: [{ id: FAVORITE }] } };
});
const push = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({ sessionPrincipalId: "user-1" }),
}));
vi.mock("@/contexts/DatasetContext", () => ({ useDataset: () => state }));
vi.mock("@/components/DashboardLayout", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/Browse", () => ({
  default: ({
    onSelectedDatasetsChange,
    onChatWithData,
  }: {
    onSelectedDatasetsChange: (ids: string[]) => void;
    onChatWithData: () => void;
  }) => (
    <>
      <button
        type="button"
        onClick={() => onSelectedDatasetsChange([FAVORITE])}
      >
        Select dataset
      </button>
      <button type="button" onClick={onChatWithData}>
        Chat with your data
      </button>
    </>
  ),
}));

test("the chat action loses a favorite that is no longer available", () => {
  const { rerender } = render(<FavoritesPage />);
  fireEvent.click(screen.getByRole("button", { name: "Select dataset" }));
  fireEvent.click(screen.getByRole("button", { name: "Chat with your data" }));
  expect(push).toHaveBeenLastCalledWith(`/chat?datasets=${FAVORITE}`);

  state.favoriteDatasets = [];
  rerender(<FavoritesPage />);
  fireEvent.click(screen.getByRole("button", { name: "Chat with your data" }));
  expect(push).toHaveBeenLastCalledWith("/chat");
});
