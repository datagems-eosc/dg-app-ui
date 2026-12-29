import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Dataset } from "@/data/dataset";
import DatasetCard from "./DatasetCard";

const { toggleFavorite } = vi.hoisted(() => ({ toggleFavorite: vi.fn() }));

vi.mock("@/contexts/DatasetContext", () => ({
  useDataset: () => ({
    toggleFavorite,
    isFavorite: () => false,
  }),
}));

describe("DatasetCard", () => {
  const mockDataset: Dataset = {
    id: "1",
    title: "Test Dataset",
    category: "Math",
    access: "Open Access",
    description: "Test description",
    size: "1 MB",
    lastUpdated: "2024-01-01",
    tags: ["test", "data"],
  };

  const defaultProps = {
    dataset: mockDataset,
    isSelected: false,
    onSelect: vi.fn(),
    onAddToCollection: vi.fn(),
  };

  it("should render dataset title", () => {
    render(<DatasetCard {...defaultProps} />);
    expect(screen.getByText("Test Dataset")).toBeInTheDocument();
  });

  it("should render dataset description", () => {
    render(<DatasetCard {...defaultProps} />);
    expect(screen.getByText("Test description")).toBeInTheDocument();
  });

  it("toggles favorite via context when the star is clicked", async () => {
    const user = userEvent.setup();
    render(<DatasetCard {...defaultProps} />);

    await user.click(screen.getByLabelText("Add to favorites"));

    expect(toggleFavorite).toHaveBeenCalledWith("1");
  });

  it("shows no collection chip from the internal category when there is no collection", () => {
    render(<DatasetCard {...defaultProps} />);
    expect(screen.queryByText("Math")).toBeNull();
  });

  it("shows genuine collection names, including Math", () => {
    render(
      <DatasetCard
        {...defaultProps}
        dataset={{
          ...mockDataset,
          category: "Weather",
          collections: [
            { id: "c1", name: "Meteo Collection", code: "meteo" },
            { id: "c2", name: "Math", code: "math" },
            { id: "c3", name: "", code: "blank" },
          ],
        }}
      />,
    );
    expect(screen.getByText("Meteo")).toBeInTheDocument();
    expect(screen.getByText("Math")).toBeInTheDocument();
    expect(screen.queryByText("Weather")).toBeNull();
  });

  describe("Select for chat", () => {
    const reason = "You can't search this dataset, so it can't be used in chat";

    it("enables Select without a disabled reason", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(
        <DatasetCard {...defaultProps} showSelectButton onSelect={onSelect} />,
      );

      await user.click(screen.getByRole("button", { name: "Select" }));

      expect(onSelect).toHaveBeenCalledWith(true);
    });

    it("disables Select with the reason as its accessible description", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(
        <DatasetCard
          {...defaultProps}
          showSelectButton
          onSelect={onSelect}
          selectDisabledReason={reason}
        />,
      );

      const select = screen.getByRole("button", { name: "Select" });
      expect(select).toBeDisabled();
      expect(select).toHaveAccessibleDescription(reason);
      await user.click(select);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("allows removing a browse-only member without selecting it or opening details", async () => {
      const onRemove = vi.fn();
      const onClick = vi.fn();
      render(
        <DatasetCard
          {...defaultProps}
          onClick={onClick}
          showSelectButton
          onSelect={vi.fn()}
          selectDisabledReason={reason}
          onRemove={onRemove}
        />,
      );
      expect(screen.getByRole("button", { name: "Select" })).toBeDisabled();
      await userEvent.click(
        screen.getByRole("button", { name: /remove .* from collection/i }),
      );
      expect(onRemove).toHaveBeenCalledOnce();
      expect(onClick).not.toHaveBeenCalled();
    });

    it("shows the reason as a tooltip on hover", async () => {
      const user = userEvent.setup();
      render(
        <DatasetCard
          {...defaultProps}
          showSelectButton
          selectDisabledReason={reason}
        />,
      );

      await user.hover(screen.getByTestId("select-disabled-reason"));

      expect(
        await screen.findByText(reason, { selector: "div" }),
      ).toBeVisible();
    });

    it("does not open the dataset when the disabled Select is tapped", async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(
        <DatasetCard
          {...defaultProps}
          onClick={onClick}
          showSelectButton
          onSelect={vi.fn()}
          selectDisabledReason={reason}
        />,
      );

      await user.click(screen.getByTestId("select-disabled-reason"));

      expect(onClick).not.toHaveBeenCalled();
    });

    it("keeps Deselect available for a dataset that is already selected", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(
        <DatasetCard
          {...defaultProps}
          showSelectButton
          isMultiSelected
          onSelect={onSelect}
          selectDisabledReason={reason}
        />,
      );

      await user.click(screen.getByRole("button", { name: "Deselect" }));

      expect(onSelect).toHaveBeenCalledWith(false);
    });
  });

  describe("Add to a collection list", () => {
    it("shows Add for a dataset not on the list", () => {
      render(<DatasetCard {...defaultProps} />);

      expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
    });

    it("shows Added for a dataset on the list, and pressing it reports the dataset again", async () => {
      const user = userEvent.setup();
      const onAddToCollection = vi.fn();
      const onClick = vi.fn();
      render(
        <DatasetCard
          {...defaultProps}
          onClick={onClick}
          onAddToCollection={onAddToCollection}
          isAddedToCollection
        />,
      );

      await user.click(screen.getByRole("button", { name: "Added" }));

      expect(onAddToCollection).toHaveBeenCalledWith(mockDataset);
      expect(onClick).not.toHaveBeenCalled();
    });

    it("highlights a dataset on the list like a selected one", () => {
      const cardClass = (props: object) => {
        const { container, unmount } = render(
          <DatasetCard {...defaultProps} {...props} />,
        );
        const className = (container.firstChild as HTMLElement).className;
        unmount();
        return className;
      };

      const plain = cardClass({});
      const selected = cardClass({ isMultiSelected: true });
      const added = cardClass({ isAddedToCollection: true });

      expect(selected).not.toBe(plain);
      expect(added).toBe(selected);
    });
  });
});
