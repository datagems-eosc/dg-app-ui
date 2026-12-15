import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Tooltip } from "./Tooltip";

const TOOLTIP_WIDTH = 300;
const VIEWPORT_WIDTH = 390;

function placeTrigger(left: number, width: number) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    left,
    width,
    right: left + width,
    top: 200,
    bottom: 230,
    height: 30,
    x: left,
    y: 200,
    toJSON: () => ({}),
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(
    TOOLTIP_WIDTH,
  );
  vi.stubGlobal("innerWidth", VIEWPORT_WIDTH);
}

async function showTooltip(position: "top" | "bottom" = "top") {
  const user = userEvent.setup();
  render(
    <Tooltip content="Reason" position={position} delay={0}>
      <span>Trigger</span>
    </Tooltip>,
  );
  await user.hover(screen.getByText("Trigger"));
  const tooltip = await screen.findByText("Reason", { selector: "div" });
  await waitFor(() => expect(tooltip.style.left).not.toBe(""));
  return tooltip;
}

describe("Tooltip", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("centres the tooltip over a trigger with room on both sides", async () => {
    placeTrigger(170, 50);

    const tooltip = await showTooltip();

    expect(tooltip.style.left).toBe("45px");
  });

  it.each([["top"], ["bottom"]] as const)(
    "keeps a %s tooltip inside the left edge of the screen",
    async (position) => {
      placeTrigger(16, 60);

      const tooltip = await showTooltip(position);

      expect(tooltip.style.left).toBe("8px");
    },
  );

  it("keeps the tooltip inside the right edge of the screen", async () => {
    placeTrigger(320, 60);

    const tooltip = await showTooltip();

    expect(tooltip.style.left).toBe(`${VIEWPORT_WIDTH - TOOLTIP_WIDTH - 8}px`);
  });
});

describe("Tooltip on keyboard focus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows on keyboard focus when asked to", () => {
    render(
      <Tooltip content="Download CSV" showOnFocus delay={0}>
        <button type="button">Save</button>
      </Tooltip>,
    );
    fireEvent.focus(screen.getByRole("button"));
    act(() => vi.runAllTimers());
    expect(screen.getByText("Download CSV")).toBeInTheDocument();

    fireEvent.blur(screen.getByRole("button"));
    expect(screen.queryByText("Download CSV")).not.toBeInTheDocument();
  });

  it("closes with Escape while focused", () => {
    render(
      <Tooltip content="Download CSV" showOnFocus delay={0}>
        <button type="button">Save</button>
      </Tooltip>,
    );
    fireEvent.focus(screen.getByRole("button"));
    act(() => vi.runAllTimers());
    fireEvent.keyDown(screen.getByRole("button"), { key: "Escape" });
    expect(screen.queryByText("Download CSV")).not.toBeInTheDocument();
  });

  it("keeps hover-only behaviour by default", () => {
    render(
      <Tooltip content="Details" delay={0}>
        <button type="button">Info</button>
      </Tooltip>,
    );
    fireEvent.focus(screen.getByRole("button"));
    act(() => vi.runAllTimers());
    expect(screen.queryByText("Details")).not.toBeInTheDocument();
  });
});
