import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MarkdownEditor } from "./MarkdownEditor";

// The real editor loads through next/dynamic; under a full-suite run that can
// take longer than the default 1 s find timeout.
const EDITOR_LOAD_TIMEOUT_MS = 10_000;

describe("MarkdownEditor", () => {
  it("mounts the real editor with the placeholder and length limit", async () => {
    render(
      <MarkdownEditor
        value=""
        onChange={vi.fn()}
        placeholder="Describe the dataset"
        maxLength={3000}
      />,
    );

    const textarea = await screen.findByPlaceholderText(
      "Describe the dataset",
      undefined,
      { timeout: EDITOR_LOAD_TIMEOUT_MS },
    );
    expect(textarea).toHaveAttribute("maxLength", "3000");
  }, 15_000);

  it("switches between editing and preview while keeping the description", async () => {
    const user = userEvent.setup();
    render(<MarkdownEditor value="**Coastal readings**" onChange={vi.fn()} />);

    const edit = await screen.findByRole(
      "button",
      { name: "Edit" },
      { timeout: EDITOR_LOAD_TIMEOUT_MS },
    );
    const preview = screen.getByRole("button", { name: "Preview" });
    expect(edit).toHaveAttribute("aria-pressed", "true");
    await user.click(preview);
    expect(preview).toHaveAttribute("aria-pressed", "true");
    expect(edit).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Coastal readings")).toBeVisible();

    edit.focus();
    await user.keyboard("{Enter}");
    expect(edit).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("textbox")).toHaveValue("**Coastal readings**");
  }, 15_000);
});
