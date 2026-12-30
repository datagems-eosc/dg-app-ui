import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Markdown from "@ui/Markdown";
import { describe, expect, it, vi } from "vitest";
import { saveOriginalFile } from "@/lib/fileDownload";
import { MarkdownTable } from "./MarkdownTable";

vi.mock("@/lib/fileDownload", () => ({ saveOriginalFile: vi.fn() }));

const readText = (file: Blob) =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsText(file);
  });

const downloadedCsv = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Download CSV" }));
  const [file, name] = vi.mocked(saveOriginalFile).mock.lastCall ?? [];
  return { name, text: file && (await readText(file)) };
};

const show = (...lines: string[]) =>
  render(
    <Markdown
      generated
      content={lines.join("\n")}
      components={{ table: MarkdownTable }}
    />,
  );

const tabs = () => screen.getAllByRole("tab").map((tab) => tab.textContent);

describe("MarkdownTable", () => {
  it("shows the table in the data panel with its headers as written", () => {
    show(
      "| Month | Μέση rain (mm) |",
      "| --- | ---: |",
      "| June | 5.8 |",
      "| July | 56.9 |",
    );

    expect(tabs()).toEqual(["Table"]);
    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent),
    ).toEqual(["Month", "Μέση rain (mm)"]);
    expect(screen.getByTestId("answer-panel-title")).toHaveTextContent(
      "2 rows",
    );
    expect(screen.getByRole("cell", { name: "June" })).toBeVisible();
    expect(screen.getByRole("cell", { name: "56.9" })).toHaveClass(
      "text-right",
    );
  });

  it("keeps cells as written, with their formatting", () => {
    show(
      "| Year | Rain | Station |",
      "| --- | --- | --- |",
      "| 2020 | **12.50** | [Tatoi](https://example.org/tatoi) |",
      "| 2021 | 7<br>8 | `TV` |",
    );

    expect(screen.getByRole("cell", { name: "2020" })).toBeVisible();
    expect(screen.getByText("12.50").tagName).toBe("STRONG");
    expect(screen.getByRole("link", { name: "Tatoi" })).toHaveAttribute(
      "href",
      "https://example.org/tatoi",
    );
    expect(screen.getByText("TV").tagName).toBe("CODE");
    expect(screen.getByText(/^7/).innerHTML).toContain("7<br>8");
  });

  it("keeps a single value as written", () => {
    show("| Year |", "| --- |", "| 2020 |");

    expect(screen.getByRole("tabpanel", { name: "Value" })).toHaveTextContent(
      "2020 Year",
    );
  });

  it("marks an empty cell as missing", () => {
    show("| City | Rain |", "| --- | --- |", "| Athens | |", "| Patras |");

    expect(screen.getAllByText("No value")).toHaveLength(2);
  });

  it("tells repeated and empty headers apart", () => {
    show("| | Max | Max |", "| --- | --- | --- |", "| June | 38.4 | 41.9 |");

    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent),
    ).toEqual(["Column 1", "Max", "Max_2"]);
    expect(screen.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(
      ["June", "38.4", "41.9"],
    );
  });

  it("shows the headers of a table without rows", () => {
    show("| City | Rain |", "| --- | --- |");

    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
    expect(screen.getByTestId("answer-panel-title")).toHaveTextContent(
      "0 rows",
    );
  });

  it("adds the chart when the table holds a time series", async () => {
    show(
      "| Day | Mean (°C) | Max (°C) |",
      "| --- | ---: | ---: |",
      "| 2024-07-01 | 27.1 | **38.4**[^1] |",
      "| 2024-07-02 | 30.2 | 41.9 |",
      "",
      "[^1]: Estimated.",
    );

    expect(tabs()).toEqual(["Table", "Chart"]);
    expect(screen.getByRole("cell", { name: "1 Jul 2024" })).toBeVisible();

    await userEvent.click(screen.getByRole("tab", { name: "Chart" }));

    expect(
      screen.getByRole("img", {
        name: /Line chart of Mean \(°C\), Max \(°C\), 2 dates/,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Download chart (PNG)" }),
    ).toBeVisible();
  });

  it("downloads the text without its formatting, and numbers as numbers", async () => {
    show(
      "| Day | Min (°C) | Station |",
      "| --- | ---: | --- |",
      "| 2024-01-01 | -3.2[^1] | [Tatoi](https://example.org/tatoi), **north** |",
      "| 2024-01-02 | 1.5 | ![Map](https://example.org/map.png) |",
      "",
      "[^1]: Estimated.",
    );

    expect(await downloadedCsv()).toEqual({
      name: "answer-2024-01-01-to-2024-01-02.csv",
      text: [
        "Day,Min (°C),Station",
        '2024-01-01,-3.2,"Tatoi, north"',
        "2024-01-02,1.5,Map",
      ].join("\r\n"),
    });
  });

  it("guards a formula in the CSV", async () => {
    show("| Name | Rain |", "| --- | --- |", "| =1+1 | 2 |");

    expect((await downloadedCsv()).text).toBe("Name,Rain\r\n'=1+1,2");
  });

  it("drops cells past the last header", () => {
    show("| City | Rain |", "| --- | --- |", "| Athens | 2 | 3 |");

    expect(screen.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(
      ["Athens", "2"],
    );
  });
});
