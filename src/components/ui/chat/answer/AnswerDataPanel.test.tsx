import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  athensMinMaxTable,
  zurichSingleTable,
} from "@/lib/answerData/fixtures/observed";
import { table } from "@/lib/answerData/fixtures/synthetic";
import { interpretAnswerData } from "@/lib/answerData/interpret";
import type { TableData } from "@/types/chat";
import { AnswerDataPanel } from "./AnswerDataPanel";

const day = (n: number) => `2020-07-${String(n).padStart(2, "0")}`;

function renderPanel(
  tableData: TableData,
  props: Partial<Parameters<typeof AnswerDataPanel>[0]> = {},
) {
  const data = interpretAnswerData(tableData);
  if (!data) throw new Error("fixture did not interpret");
  const onDownloadCsv = vi.fn();
  const onDownloadChart = vi.fn();
  render(
    <AnswerDataPanel
      data={data}
      onDownloadCsv={onDownloadCsv}
      onDownloadChart={onDownloadChart}
      {...props}
    />,
  );
  return { onDownloadCsv, onDownloadChart };
}

const tabs = () => screen.getAllByRole("tab").map((tab) => tab.textContent);

describe("AnswerDataPanel", () => {
  it("offers Table, Chart and SQL in that order, starting on Table", () => {
    renderPanel(athensMinMaxTable, { sqlView: <p>sql here</p> });
    expect(tabs()).toEqual(["Table", "Chart", "SQL"]);
    expect(screen.getByRole("tab", { name: "Table" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("1 Jul 2020")).toBeInTheDocument();
    expect(screen.getAllByText("22.3").length).toBeGreaterThan(0);
  });

  it("names the rows and date range in the header", () => {
    renderPanel(athensMinMaxTable);
    expect(screen.getByTestId("answer-panel-title")).toHaveTextContent(
      "31 rows · 1 Jul 2020 – 31 Jul 2020",
    );
  });

  it("offers no Chart without a date or time column", () => {
    renderPanel(
      table(
        ["city", "population"],
        [
          ["Athens", 643452],
          ["Patras", 215922],
        ],
      ),
      { sqlView: <p>sql</p> },
    );
    expect(tabs()).toEqual(["Table", "SQL"]);
  });

  it("offers no SQL view when the answer has no SQL", () => {
    renderPanel(athensMinMaxTable);
    expect(tabs()).toEqual(["Table", "Chart"]);
  });

  it("downloads CSV from Table and the chart image from Chart", async () => {
    const user = userEvent.setup();
    const { onDownloadCsv, onDownloadChart } = renderPanel(athensMinMaxTable, {
      sqlView: <p>sql</p>,
    });
    await user.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(onDownloadCsv).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("tab", { name: "Chart" }));
    await user.click(
      screen.getByRole("button", { name: "Download chart (PNG)" }),
    );
    expect(onDownloadChart).toHaveBeenCalledOnce();

    await user.click(screen.getByRole("tab", { name: "SQL" }));
    expect(screen.queryByRole("button", { name: /Download/ })).toBeNull();
    expect(screen.getByText("sql")).toBeInTheDocument();
  });

  it("draws every numeric column sharing a unit, each in its own colour", async () => {
    const user = userEvent.setup();
    renderPanel(athensMinMaxTable);
    await user.click(screen.getByRole("tab", { name: "Chart" }));
    const lines = document.querySelectorAll("[data-series]");
    expect([...lines].map((line) => line.getAttribute("data-series"))).toEqual([
      "min_tmin_celsius",
      "max_tmax_celsius",
    ]);
    expect(lines[0].getAttribute("stroke")).not.toBe(
      lines[1].getAttribute("stroke"),
    );
    expect(screen.getByText("20°")).toBeInTheDocument();
    expect(screen.getByText("40°")).toBeInTheDocument();
  });

  it("draws the new columns when the data changes", async () => {
    const user = userEvent.setup();
    const props = { onDownloadCsv: vi.fn(), onDownloadChart: vi.fn() };
    const first = interpretAnswerData(
      table(
        ["date", "a"],
        [
          [day(1), 1],
          [day(2), 2],
        ],
      ),
    );
    const next = interpretAnswerData(
      table(
        ["date", "b"],
        [
          [day(1), 3],
          [day(2), 4],
        ],
      ),
    );
    const view = render(<AnswerDataPanel data={first} {...props} />);
    await user.click(screen.getByRole("tab", { name: "Chart" }));
    view.rerender(<AnswerDataPanel data={next} {...props} />);
    const lines = document.querySelectorAll("[data-series]");
    expect([...lines].map((line) => line.getAttribute("data-series"))).toEqual([
      "b",
    ]);
  });

  it("starts with only the first column when the units differ, on a plain axis", async () => {
    const user = userEvent.setup();
    renderPanel(
      table(
        ["date", "max_tmax_celsius", "precipitation_mm"],
        [
          [day(1), 30, 0.5],
          [day(2), 31, 1.5],
        ],
      ),
    );
    await user.click(screen.getByRole("tab", { name: "Chart" }));
    expect(document.querySelectorAll("[data-series]")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: /Columns to draw/ }));
    await user.click(
      screen.getByRole("checkbox", { name: /Precipitation mm/ }),
    );
    expect(document.querySelectorAll("[data-series]")).toHaveLength(2);
    expect(screen.queryByText(/°$/)).toBeNull();
    expect(screen.getByText(/different units/)).toBeInTheDocument();
  });

  it("draws at most five columns and lists text columns as not drawable", async () => {
    const user = userEvent.setup();
    const names = ["a", "b", "c", "d", "e", "f"];
    renderPanel(
      table(
        ["date", ...names.map((n) => `${n}_temperature_celsius`), "station"],
        [
          [day(1), 1, 2, 3, 4, 5, 6, "X"],
          [day(2), 2, 3, 4, 5, 6, 7, "Y"],
        ],
      ),
    );
    await user.click(screen.getByRole("tab", { name: "Chart" }));
    expect(document.querySelectorAll("[data-series]")).toHaveLength(5);

    await user.click(screen.getByRole("button", { name: /Columns to draw/ }));
    const list = screen.getByRole("group", { name: "Columns to draw" });
    expect(
      within(list).getByRole("checkbox", { name: /F temperature/ }),
    ).toBeDisabled();
    expect(
      within(list).getByRole("checkbox", { name: /Station/ }),
    ).toBeDisabled();
    expect(within(list).getByText(/text, can’t be drawn/)).toBeInTheDocument();

    await user.click(
      within(list).getByRole("checkbox", { name: /A temperature/ }),
    );
    expect(
      within(list).getByRole("checkbox", { name: /F temperature/ }),
    ).toBeEnabled();
  });

  it("shows a single value as a value card", () => {
    renderPanel(zurichSingleTable, { sqlView: <p>sql</p> });
    expect(tabs()).toEqual(["Value", "SQL"]);
    expect(screen.getByText("22.2 °C")).toBeInTheDocument();
  });

  it("labels a run result in the header", () => {
    renderPanel(athensMinMaxTable, { title: "Run result", detail: "3.1 s" });
    expect(screen.getByTestId("answer-panel-title")).toHaveTextContent(
      "Run result · 31 rows · 3.1 s · 1 Jul 2020 – 31 Jul 2020",
    );
  });
});
