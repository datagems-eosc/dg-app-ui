import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

const renderModal = (onClose = vi.fn()) =>
  render(
    <ManageGroupsModal
      isOpen
      onClose={onClose}
      onSave={vi.fn()}
      selectedGroupIds={[]}
    />,
  );

const failGroupsWithDetails = () =>
  queryUserGroups.mockRejectedValue(
    gatewayErrorFromResponse(424, upstreamFailureBody(503)),
  );

const openErrorDetails = async () => {
  await userEvent.click(
    await screen.findByRole("button", { name: "Show error details" }),
  );
};

describe("ManageGroupsModal", () => {
  beforeEach(() => {
    queryUserGroups.mockReset();
  });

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

  it("shows fixed copy, not the text of an error the UI did not write", async () => {
    queryUserGroups.mockRejectedValue(
      new TypeError("Cannot read properties of undefined (reading 'items')"),
    );
    renderModal();

    expect(
      await screen.findByText("Failed to load groups"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Cannot read properties/),
    ).not.toBeInTheDocument();
  });

  it("closes only the error details on Escape, keeping Manage groups open", async () => {
    const onClose = vi.fn();
    failGroupsWithDetails();
    renderModal(onClose);
    await openErrorDetails();

    await userEvent.keyboard("{Escape}");

    expect(
      screen.queryByRole("dialog", { name: "Error details" }),
    ).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("opens the error details above Manage groups", async () => {
    failGroupsWithDetails();
    renderModal();
    await openErrorDetails();

    const layerOf = (name: string) =>
      Number(
        screen
          .getByRole("dialog", { name })
          .parentElement?.className.match(/\bz-\[(\d+)\]/)?.[1],
      );
    expect(layerOf("Error details")).toBeGreaterThan(layerOf("Manage Groups"));
  });

  it("still closes Manage groups on Escape when no details are open", async () => {
    const onClose = vi.fn();
    queryUserGroups.mockResolvedValue({ items: [] });
    renderModal(onClose);

    await userEvent.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
