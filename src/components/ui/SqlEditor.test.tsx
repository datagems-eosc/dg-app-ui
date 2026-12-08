import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SqlEditor } from "./SqlEditor";

describe("SqlEditor", () => {
  it("shows the SQL while the editor loads, then the editor", async () => {
    render(<SqlEditor label="SQL" value="SELECT 1" onChange={vi.fn()} />);

    expect(screen.getByText("SELECT 1")).toBeInTheDocument();
    expect(
      await screen.findByRole("textbox", { name: "SQL" }, { timeout: 10_000 }),
    ).toHaveTextContent("SELECT 1");
  }, 15_000);
});
