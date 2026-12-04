import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Grid2X2, ListChecks } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Switch from "./Switch";

const onChange = vi.fn();
const labels = {
  label: "Collection action",
  leftLabel: "Create New",
  rightLabel: "Add to existing",
};

beforeEach(() => onChange.mockClear());

describe("Switch", () => {
  it("supports text-only options and reflects the controlled selection", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <Switch {...labels} value="left" onChange={onChange} variant="filled" />,
    );
    const group = screen.getByRole("group", { name: "Collection action" });
    const create = within(group).getByRole("button", { name: "Create New" });
    const add = within(group).getByRole("button", { name: "Add to existing" });
    expect(create).toHaveAttribute("aria-pressed", "true");
    expect(add).toHaveAttribute("aria-pressed", "false");

    await user.click(within(add).getByText("Add to existing"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("right");
    expect(add).toHaveAttribute("aria-pressed", "false");

    rerender(
      <Switch {...labels} value="right" onChange={onChange} variant="filled" />,
    );
    expect(create).toHaveAttribute("aria-pressed", "false");
    expect(add).toHaveAttribute("aria-pressed", "true");
  });

  it("names icon-only options and lets the keyboard change the selection", async () => {
    const user = userEvent.setup();
    render(
      <Switch
        label="Dataset layout"
        leftLabel="List view"
        rightLabel="Grid view"
        leftIcon={ListChecks}
        rightIcon={Grid2X2}
        value="right"
        onChange={onChange}
        iconOnly
      />,
    );
    const list = screen.getByRole("button", { name: "List view" });
    const grid = screen.getByRole("button", { name: "Grid view" });
    expect(grid).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("List view")).toBeNull();

    await user.tab();
    expect(list).toHaveFocus();
    await user.keyboard(" ");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("left");
  });

  it("keeps both labels visible when either icon is missing", () => {
    render(
      <Switch
        {...labels}
        value="left"
        onChange={onChange}
        leftIcon={ListChecks}
        iconOnly
      />,
    );

    expect(screen.getByText("Create New")).toBeVisible();
    expect(screen.getByText("Add to existing")).toBeVisible();
  });

  it("cannot change the selection inside a disabled form fieldset", async () => {
    render(
      <fieldset disabled>
        <Switch {...labels} value="left" onChange={onChange} />
      </fieldset>,
    );
    const add = screen.getByRole("button", { name: "Add to existing" });
    expect(add).toBeDisabled();
    await userEvent.click(add);
    expect(onChange).not.toHaveBeenCalled();
  });
});
