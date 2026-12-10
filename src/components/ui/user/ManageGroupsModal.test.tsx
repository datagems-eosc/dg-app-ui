import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { gatewayErrorFromResponse } from "@/lib/gatewayError";
import {
  CORRELATION_ID,
  upstreamFailureBody,
} from "@/lib/gatewayError.fixtures";

const queryUserGroups = vi.fn();

vi.mock("@/hooks/useApi", () => ({
  useApi: () => ({ hasToken: true, queryUserGroups }),
}));
vi.mock("@/lib/logger", () => ({ logError: vi.fn() }));

import { ManageGroupsModal } from "./ManageGroupsModal";

const renderModal = () =>
  render(
    <ManageGroupsModal
      isOpen
      onClose={vi.fn()}
      onSave={vi.fn()}
      selectedGroupIds={[]}
    />,
  );

describe("ManageGroupsModal", () => {
  it("keeps the reference of a failed group list behind a button", async () => {
    queryUserGroups.mockRejectedValue(
      gatewayErrorFromResponse(424, upstreamFailureBody(503)),
    );
    renderModal();

    expect(
      await screen.findByText("The service is temporarily unavailable."),
    ).toBeInTheDocument();
    expect(screen.queryByText(CORRELATION_ID)).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", { name: "Show error details" }),
    );

    expect(screen.getByText(CORRELATION_ID)).toBeInTheDocument();
  });
});
