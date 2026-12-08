import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import type { FilePreviewTab } from "@/types/filePreview";
import FilePreviewTabs, { DATA_TABS } from "./FilePreviewTabs";

function Tabs() {
  const [tab, setTab] = useState<FilePreviewTab>("preview");
  return (
    <FilePreviewTabs tabs={DATA_TABS} activeTab={tab} onTabChange={setTab} />
  );
}
it("links keyboard tabs to panels and wraps focus", () => {
  render(<Tabs />);
  const tabs = screen.getAllByRole("tab");
  expect(screen.getByRole("tablist")).toBeInTheDocument();
  expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  tabs[0].focus();
  fireEvent.keyDown(tabs[0], { key: "ArrowRight" });
  expect(tabs[1]).toHaveFocus();
  expect(tabs[1]).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(tabs[1], { key: "End" });
  expect(tabs[2]).toHaveFocus();
  fireEvent.keyDown(tabs[2], { key: "ArrowRight" });
  expect(tabs[0]).toHaveFocus();
  fireEvent.keyDown(tabs[0], { key: "ArrowLeft" });
  expect(tabs[2]).toHaveFocus();
  fireEvent.keyDown(tabs[2], { key: "Home" });
  expect(tabs[0]).toHaveFocus();
  expect(tabs[0]).toHaveAttribute("aria-controls");
});

it("shows only the tabs it is given, Summary first, in sentence case", () => {
  const onTabChange = vi.fn();
  render(
    <FilePreviewTabs
      tabs={["summary", "preview", "statistics", "dataQuality"]}
      activeTab="summary"
      onTabChange={onTabChange}
    />,
  );
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Summary",
    "Preview",
    "Statistics",
    "Data quality",
  ]);
  fireEvent.keyDown(screen.getByRole("tab", { name: "Summary" }), {
    key: "End",
  });
  expect(onTabChange).toHaveBeenLastCalledWith("dataQuality");
});

it("leaves out tabs a file lacks", () => {
  render(
    <FilePreviewTabs
      tabs={["summary", "preview"]}
      activeTab="preview"
      onTabChange={() => {}}
    />,
  );
  expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "Summary",
    "Preview",
  ]);
});
