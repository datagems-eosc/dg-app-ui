import { fireEvent, render, screen, within } from "@testing-library/react";
import { stubLayout } from "@ui/__testing__/layout";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readDatasetContents } from "@/lib/datasetContents";
import DatasetContents from "./DatasetContents";

/** Sanitized profile graphs shaped like the dev captures. */
type Node = { id: string; labels: string[]; properties?: object };

const file = (id: string, labels: string[], properties: object): Node => ({
  id,
  labels: ["Data", "cr:FileObject", ...labels],
  properties,
});
const edge = (from: string, to: string, label: string) => ({
  from,
  to,
  labels: [label],
});
function described(id: string, source: string, properties: object = {}) {
  return {
    nodes: [
      { id, labels: ["cr:RecordSet"], properties: { name: id, ...properties } },
      {
        id: `${id}-col`,
        labels: ["Column", "cr:Field"],
        properties: { name: `${id}_value`, dataType: "sc:Integer" },
      },
    ],
    edges: [
      edge(id, `${id}-col`, "field"),
      edge(`${id}-col`, source, "source/fileObject"),
    ],
  };
}
const profile = (
  nodes: Node[],
  ...parts: { nodes: Node[]; edges: ReturnType<typeof edge>[] }[]
) => ({
  nodes: [...nodes, ...parts.flatMap((part) => part.nodes)],
  edges: parts.flatMap((part) => part.edges),
});

const csv = (id: string, name: string) =>
  file(id, ["CSV"], {
    name,
    encodingFormat: "text/csv",
    contentSize: "2048 B",
  });

function renderContents(raw: unknown) {
  return render(
    <DatasetContents
      datasetId="ds"
      contents={readDatasetContents(raw)}
      download={vi.fn()}
      principalId="user"
      canDownload={false}
    />,
  );
}

const card = () => screen.getByRole("article");
const rail = () => screen.getByRole("navigation", { name: /^Dataset / });
const longName = "assessment-results-for-all-regions-and-reporting-periods.csv";

afterEach(() => vi.restoreAllMocks());

describe("Inside this dataset", () => {
  it("is a titled target for the facts bar's count", () => {
    renderContents(profile([csv("a", "a.csv")]));
    const section = screen.getByRole("region", { name: "Inside this dataset" });
    expect(section).toHaveAttribute("id", "dataset-contents");
    expect(section).toHaveAttribute("tabindex", "-1");
  });

  it("tells no files from an unreadable profile", () => {
    const { rerender } = renderContents({ nodes: [], edges: [] });
    expect(screen.getByRole("status")).toHaveTextContent(
      "No files in this dataset",
    );
    rerender(
      <DatasetContents
        datasetId="ds"
        contents={readDatasetContents("not json")}
        download={vi.fn()}
        principalId="user"
        canDownload={false}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "The file profile could not be loaded",
    );
  });

  it("shows a single CSV as one card, without navigation", () => {
    renderContents(profile([csv("a", "assessment.csv")], described("rs", "a")));
    expect(
      within(card()).getByRole("heading", { name: "assessment.csv" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).toBeNull();
    const heading = within(card()).getByRole("heading");
    expect(heading).not.toHaveClass("sr-only");
    expect(heading).not.toHaveClass("@max-4xl/contents:sr-only");
  });

  it("leaves the name to the picker on narrow screens, still naming the card", () => {
    renderContents(profile([csv("a", "a.csv"), csv("b", "b.csv")]));
    const heading = within(card()).getByRole("heading", { name: "a.csv" });
    expect(card()).toHaveAccessibleName("a.csv");
    // Hidden only below the wide layout, where the picker shows the name;
    // beside the list on wide screens it stays visible.
    expect(heading).toHaveClass("@max-4xl/contents:sr-only");
    expect(heading).not.toHaveClass("sr-only");
  });

  it("offers the full name when the picker shortens it", () => {
    stubLayout({ width: 200 });
    renderContents(profile([csv("a", longName), csv("b", "b.csv")]));

    const fullName = within(card()).getByRole("button", { name: "Full name" });
    const heading = within(card()).getByRole("heading", { name: longName });
    expect(fullName).toHaveAttribute("aria-expanded", "false");
    expect(fullName).toHaveAttribute("aria-controls", heading.id);
    // The accessible name is always whole. The expanded copy is visible text.
    const currentText = () =>
      within(heading).queryByText(longName, { ignore: ".sr-only" });
    expect(currentText()).toBeNull();

    fireEvent.click(fullName);
    const hideName = within(card()).getByRole("button", { name: "Hide name" });
    expect(hideName).toHaveAttribute("aria-expanded", "true");
    expect(currentText()).toBeVisible();

    fireEvent.click(hideName);
    expect(fullName).toHaveAccessibleName("Full name");
    expect(fullName).toHaveAttribute("aria-expanded", "false");
    expect(currentText()).toBeNull();
  });

  it("reveals the full name when a single card shortens its heading", () => {
    stubLayout({ width: 200 });
    renderContents(profile([csv("a", longName)]));

    const heading = within(card()).getByRole("heading", { name: longName });
    const currentText = () =>
      within(heading).queryByText(longName, { ignore: ".sr-only" });
    expect(currentText()).toBeNull();

    fireEvent.click(within(card()).getByRole("button", { name: "Full name" }));

    expect(currentText()).toBeVisible();
    expect(
      within(card()).getByRole("button", { name: "Hide name" }),
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("omits the disclosure when the picker name fits exactly", () => {
    stubLayout({ width: longName.length * 8 });
    renderContents(profile([csv("a", longName), csv("b", "b.csv")]));

    const picker = screen.getByRole("navigation", { name: "Choose a file" });
    expect(within(picker).getByText(longName)).toBeVisible();
    expect(
      within(card()).queryByRole("button", { name: "Full name" }),
    ).toBeNull();
  });

  it("collapses the disclosure on a new selection and when returning", () => {
    stubLayout({ width: 200 });
    const nextName = "assessment-results-for-all-schools-and-subjects.csv";
    renderContents(profile([csv("a", longName), csv("b", nextName)]));
    const picker = screen.getByRole("navigation", { name: "Choose a file" });
    const toggle = () =>
      within(card()).getByRole("button", { name: "Full name" });

    fireEvent.click(toggle());
    fireEvent.click(within(picker).getByRole("button", { name: "Next file" }));
    expect(card()).toHaveAccessibleName(nextName);
    expect(toggle()).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(
      within(picker).getByRole("button", { name: "Previous file" }),
    );
    expect(card()).toHaveAccessibleName(longName);
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
  });

  it("selects files from the list and the picker, and the card follows", () => {
    renderContents(
      profile(
        [csv("a", "a.csv"), csv("b", "b.csv")],
        described("ra", "a"),
        described("rb", "b"),
      ),
    );
    expect(within(card()).getByRole("heading")).toHaveTextContent("a.csv");
    expect(card()).toHaveTextContent("ra_value");
    fireEvent.click(within(rail()).getByRole("button", { name: /b\.csv/ }));
    expect(within(card()).getByRole("heading")).toHaveTextContent("b.csv");
    expect(card()).toHaveTextContent("rb_value");
    const picker = screen.getByRole("navigation", { name: "Choose a file" });
    fireEvent.click(
      within(picker).getByRole("button", { name: "Previous file" }),
    );
    expect(within(card()).getByRole("heading")).toHaveTextContent("a.csv");
  });

  it("keeps the tab across selections and falls back where the selection lacks it", () => {
    renderContents(
      profile(
        [
          csv("a", "a.csv"),
          file("p", ["PDF"], {
            name: "notes.pdf",
            encodingFormat: "application/pdf",
            contentSize: "20971520 B",
          }),
          csv("b", "b.csv"),
        ],
        described("ra", "a"),
        described("rb", "b"),
      ),
    );
    fireEvent.click(screen.getByRole("tab", { name: "Statistics" }));
    fireEvent.click(within(rail()).getByRole("button", { name: /notes\.pdf/ }));
    expect(screen.queryAllByRole("tab")).toEqual([]);
    fireEvent.click(within(rail()).getByRole("button", { name: /b\.csv/ }));
    expect(screen.getByRole("tab", { name: "Statistics" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("opens a database to its tables, each once", () => {
    const connection = (id: string) => ({
      id,
      labels: ["RelationalDatabase", "Data", "dg:DatabaseConnection"],
      properties: { name: "ds_era5_land", encodingFormat: "text/sql" },
    });
    const table = (id: string, name: string) =>
      file(id, ["Table"], { name, encodingFormat: "text/sql" });
    renderContents(
      profile(
        [
          connection("c1"),
          connection("c2"),
          table("x1", "meteo_tp"),
          table("y1", "landcover"),
          table("x2", "meteo_tp"),
          table("y2", "landcover"),
        ],
        described("rx", "x2"),
        described("ry", "y2"),
        {
          nodes: [],
          edges: [
            edge("x1", "c1", "containedIn"),
            edge("y1", "c1", "containedIn"),
            edge("x2", "c2", "containedIn"),
            edge("y2", "c2", "containedIn"),
          ],
        },
      ),
    );
    expect(
      within(rail()).getByRole("heading", { name: /^Tables\s*2$/ }),
    ).toBeInTheDocument();
    expect(
      within(rail())
        .getAllByRole("button")
        .map((row) => row.textContent),
    ).toEqual(["meteo_tp", "landcover"]);
    expect(card()).toHaveTextContent("rx_value");
  });

  it("keeps summaries the profile links to no file under Other summaries", () => {
    renderContents(
      profile([csv("a", "a.csv"), csv("b", "b.csv")], {
        nodes: [
          {
            id: "loose",
            labels: ["cr:RecordSet"],
            properties: { name: "a.csv", summary: "Unlinked text" },
          },
        ],
        edges: [],
      }),
    );
    const other = screen.getByRole("region", { name: /Other summaries/ });
    expect(other).toHaveTextContent("Unlinked text");
    expect(screen.queryByRole("tab", { name: "Summary" })).toBeNull();
  });

  it("goes back to the first item when the selection leaves the profile", () => {
    const { rerender } = renderContents(
      profile([csv("a", "a.csv"), csv("b", "b.csv")]),
    );
    fireEvent.click(within(rail()).getByRole("button", { name: /b\.csv/ }));
    rerender(
      <DatasetContents
        datasetId="ds"
        contents={readDatasetContents(
          profile([csv("a", "a.csv"), csv("c", "c.csv")]),
        )}
        download={vi.fn()}
        principalId="user"
        canDownload={false}
      />,
    );
    expect(within(card()).getByRole("heading")).toHaveTextContent("a.csv");
  });

  it("opens on Summary when the selection has one, otherwise on Preview", () => {
    renderContents(
      profile(
        [csv("a", "a.csv"), csv("b", "b.csv")],
        described("ra", "a", { summary: "About a" }),
        described("rb", "b"),
      ),
    );
    expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tabpanel")).toHaveTextContent("About a");
    fireEvent.click(within(rail()).getByRole("button", { name: /b\.csv/ }));
    expect(screen.getByRole("tab", { name: "Preview" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});
