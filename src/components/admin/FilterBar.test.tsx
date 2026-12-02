import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/test/render";
import { FilterBar, SearchField } from "./FilterBar";
import { Select } from "./Field";

describe("SearchField", () => {
  it("reads its hint with the box, and keeps the box as the field's last line so a filter row lines up on it", () => {
    renderWithProviders(
      <FilterBar>
        <SearchField label="Customer phone" hint="Works with the last 4 digits." value="" onChange={vi.fn()} />
        <Select label="Status" value="" onChange={vi.fn()} options={[{ value: "paid", label: "Paid" }]} />
      </FilterBar>,
    );
    const box = screen.getByRole("searchbox", { name: "Customer phone" });
    expect(box).toHaveAccessibleDescription("Works with the last 4 digits.");
    // The row aligns its fields on their end: a hint under the box would lift the box above the select beside it.
    const field = box.closest("div.flex-col");
    expect(field?.lastElementChild).toContainElement(box);
    const hint = screen.getByText("Works with the last 4 digits.");
    expect(field).toContainElement(hint);
    expect(hint.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("search")).toHaveClass("items-end");
  });

  it("has no description without a hint", () => {
    renderWithProviders(<SearchField label="Reference" value="" onChange={vi.fn()} />);
    expect(screen.getByRole("searchbox", { name: "Reference" })).not.toHaveAttribute("aria-describedby");
  });
});
