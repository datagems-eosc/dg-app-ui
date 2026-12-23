import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmationModal } from "./ConfirmationModal";

describe("ConfirmationModal", () => {
  const defaultProps = {
    isVisible: true,
    onClose: vi.fn(),
    onConfirm: vi.fn(),
    title: "Test Modal",
    message1: "Primary message",
    message2: "Secondary message",
  };

  it("should not render when isVisible is false", () => {
    const { container } = render(
      <ConfirmationModal {...defaultProps} isVisible={false} />,
    );

    expect(container.firstChild).toBeNull();
  });

  it("should render with correct content when visible", () => {
    render(<ConfirmationModal {...defaultProps} />);

    expect(screen.getByText("Test Modal")).toBeInTheDocument();
    expect(screen.getByText("Primary message")).toBeInTheDocument();
    expect(screen.getByText("Secondary message")).toBeInTheDocument();
  });

  it("should have proper ARIA attributes", () => {
    render(<ConfirmationModal {...defaultProps} />);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("aria-labelledby", "modal-title");
    expect(dialog).toHaveAttribute("aria-describedby", "modal-description");
  });

  it("should call onClose when Cancel button is clicked", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<ConfirmationModal {...defaultProps} onClose={onClose} />);

    const cancelButton = screen.getByRole("button", { name: /cancel/i });
    await user.click(cancelButton);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("should call onConfirm when Confirm button is clicked", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(<ConfirmationModal {...defaultProps} onConfirm={onConfirm} />);

    const confirmButton = screen.getByRole("button", { name: /confirm/i });
    await user.click(confirmButton);

    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("should disable buttons when isLoading is true", () => {
    render(<ConfirmationModal {...defaultProps} isLoading={true} />);

    const cancelButton = screen.getByRole("button", { name: /cancel/i });
    const confirmButton = screen.getByRole("button", { name: /loading/i });

    expect(cancelButton).toBeDisabled();
    expect(confirmButton).toBeDisabled();
    expect(confirmButton).toHaveTextContent("Loading...");
  });

  it("should call onClose when X icon is clicked", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<ConfirmationModal {...defaultProps} onClose={onClose} />);

    const closeButton = screen.getByRole("button", { name: /close modal/i });
    await user.click(closeButton);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("should call onClose when Escape key is pressed", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<ConfirmationModal {...defaultProps} onClose={onClose} />);

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("should not call onClose when Escape is pressed while loading", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <ConfirmationModal
        {...defaultProps}
        onClose={onClose}
        isLoading={true}
      />,
    );

    await user.keyboard("{Escape}");

    await waitFor(
      () => {
        expect(onClose).not.toHaveBeenCalled();
      },
      { timeout: 100 },
    );
  });

  it("should call onClose when backdrop is clicked", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<ConfirmationModal {...defaultProps} onClose={onClose} />);

    const backdrop = screen.getByRole("dialog");
    await user.click(backdrop);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("should not call onClose when backdrop is clicked while loading", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <ConfirmationModal
        {...defaultProps}
        onClose={onClose}
        isLoading={true}
      />,
    );

    const backdrop = screen.getByRole("dialog");
    await user.click(backdrop);

    expect(onClose).not.toHaveBeenCalled();
  });

  it("should render with custom button text", () => {
    render(
      <ConfirmationModal
        {...defaultProps}
        confirmText="Delete"
        cancelText="Go Back"
      />,
    );

    expect(screen.getByRole("button", { name: /delete/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /go back/i }),
    ).toBeInTheDocument();
  });

  it("should render with danger variant styling", () => {
    render(<ConfirmationModal {...defaultProps} confirmVariant="danger" />);

    const confirmButton = screen.getByRole("button", { name: /confirm/i });
    expect(confirmButton).toHaveClass("bg-red-550");
  });

  it("keeps the inline action layout, with the Cancel icon, by default", () => {
    render(<ConfirmationModal {...defaultProps} />);

    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel.querySelector("svg")).not.toBeNull();
    expect(cancel.parentElement).toHaveClass("flex", "justify-center");
    expect(cancel.parentElement).not.toHaveClass("flex-col");
    expect(screen.getByRole("button", { name: "Confirm" })).not.toHaveClass(
      "w-full",
    );
  });

  it("stacks unwrapped full-width actions on narrow screens when asked", () => {
    render(
      <ConfirmationModal
        {...defaultProps}
        confirmText="Grant Browse"
        actionLayout="responsive"
      />,
    );

    const cancel = screen.getByRole("button", { name: "Cancel" });
    const confirm = screen.getByRole("button", { name: "Grant Browse" });
    // No icon repeating the header's close control.
    expect(cancel.querySelector("svg")).toBeNull();
    expect(cancel.parentElement).toHaveClass("flex-col", "sm:flex-row");
    for (const action of [cancel, confirm]) {
      expect(action).toHaveClass("w-full", "whitespace-nowrap", "sm:w-auto");
    }
  });

  it("should render with custom icon", () => {
    const customIcon = <div data-testid="custom-icon">Custom Icon</div>;

    render(<ConfirmationModal {...defaultProps} icon={customIcon} />);

    expect(screen.getByTestId("custom-icon")).toBeInTheDocument();
  });

  it("should set body overflow to hidden when modal is open", () => {
    const { unmount } = render(<ConfirmationModal {...defaultProps} />);

    expect(document.body.style.overflow).toBe("hidden");

    unmount();

    expect(document.body.style.overflow).toBe("unset");
  });

  it("should trap focus within modal", async () => {
    const user = userEvent.setup();

    render(<ConfirmationModal {...defaultProps} />);

    const closeButton = screen.getByRole("button", { name: /close modal/i });
    const cancelButton = screen.getByRole("button", { name: /cancel/i });
    const confirmButton = screen.getByRole("button", { name: /confirm/i });

    // Wait for the modal's initial-focus timer before exercising Tab.
    // Manually focusing early lets that timer interrupt the tab sequence.
    await waitFor(() => expect(closeButton).toHaveFocus());

    await user.tab();
    expect(cancelButton).toHaveFocus();

    await user.tab();
    expect(confirmButton).toHaveFocus();

    await user.tab();
    expect(closeButton).toHaveFocus();
  });

  it("should restore focus to previous element on unmount", async () => {
    const triggerButton = document.createElement("button");
    triggerButton.setAttribute("data-testid", "trigger");
    document.body.appendChild(triggerButton);
    triggerButton.focus();

    const { unmount } = render(<ConfirmationModal {...defaultProps} />);

    unmount();

    await waitFor(() => {
      expect(triggerButton).toHaveFocus();
    });

    document.body.removeChild(triggerButton);
  });

  describe("focusScope", () => {
    it("keeps the default panel free of the layered focus target", () => {
      render(<ConfirmationModal {...defaultProps} />);
      const panel = screen.getByRole("heading", { name: "Test Modal" })
        .parentElement?.parentElement;
      expect(panel).not.toHaveAttribute("tabindex");
    });

    it("takes focus, answers Escape once, and restores the trigger when layered", async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      const trigger = document.createElement("button");
      document.body.appendChild(trigger);
      try {
        trigger.focus();
        const { rerender } = render(
          <ConfirmationModal
            {...defaultProps}
            onClose={onClose}
            focusScope="layered"
          />,
        );
        expect(
          screen.getByRole("button", { name: /close modal/i }),
        ).toHaveFocus();

        await user.keyboard("{Escape}");
        expect(onClose).toHaveBeenCalledTimes(1);

        rerender(
          <ConfirmationModal
            {...defaultProps}
            isVisible={false}
            onClose={onClose}
            focusScope="layered"
          />,
        );
        expect(trigger).toHaveFocus();
      } finally {
        trigger.remove();
      }
    });

    it("keeps the close button in the tab order for danger confirmations", async () => {
      const user = userEvent.setup();
      render(
        <ConfirmationModal
          {...defaultProps}
          isVisible
          confirmVariant="danger"
          focusScope="layered"
        />,
      );

      const close = screen.getByRole("button", { name: "Close modal" });
      expect(close).toHaveFocus();
      await user.tab();
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
      await user.tab({ shift: true });
      expect(close).toHaveFocus();
    });

    it("ignores Escape while loading when layered", async () => {
      const user = userEvent.setup();
      const onClose = vi.fn();
      render(
        <ConfirmationModal
          {...defaultProps}
          onClose={onClose}
          isLoading
          focusScope="layered"
        />,
      );
      await user.keyboard("{Escape}");
      expect(onClose).not.toHaveBeenCalled();
    });

    it("does not move focus again when its parent re-renders with a new onClose", async () => {
      const user = userEvent.setup();
      const { rerender } = render(
        <ConfirmationModal
          {...defaultProps}
          onClose={() => {}}
          focusScope="layered"
        />,
      );
      await user.tab();
      const cancel = screen.getByRole("button", { name: /cancel/i });
      expect(cancel).toHaveFocus();

      rerender(
        <ConfirmationModal
          {...defaultProps}
          onClose={() => {}}
          focusScope="layered"
        />,
      );
      expect(cancel).toHaveFocus();
    });
  });
});
