import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/test/render";
import { Dialog } from "./Dialog";

/** Radix starts listening for outside pointer-downs one tick after the dialog opens. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * A click on the page behind the dialog (a modal sets pointer-events: none there, so the check is off). It goes to a
 * fresh element: user-event reuses an earlier check cached on document.body even with the check off.
 */
async function clickOutside() {
  await tick();
  const outside = document.body.appendChild(document.createElement("div"));
  await userEvent.setup({ pointerEventsCheck: 0 }).click(outside);
  outside.remove();
}

describe("Dialog outside clicks", () => {
  it("closes on a click outside by default", async () => {
    const onOpenChange = vi.fn();
    renderWithProviders(
      <Dialog open onOpenChange={onOpenChange} title="Edit">
        <p>Body</p>
      </Dialog>,
    );
    await clickOutside();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("with closeOnOutsideClick false stays open on a click outside, and still closes with Escape", async () => {
    const onOpenChange = vi.fn();
    renderWithProviders(
      <Dialog open onOpenChange={onOpenChange} title="Refund" closeOnOutsideClick={false}>
        <p>Body</p>
      </Dialog>,
    );
    await clickOutside();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Refund" })).toBeInTheDocument();
    await userEvent.setup().keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("Dialog focus return", () => {
  function Section({ saves }: { saves: boolean }) {
    const [open, setOpen] = useState(false);
    const [saved, setSaved] = useState(false);
    const heading = useRef<HTMLHeadingElement>(null);
    return (
      <>
        <h2 ref={heading} tabIndex={-1}>
          Section
        </h2>
        <button type="button" disabled={saved} onClick={() => setOpen(true)}>
          Save
        </button>
        <Dialog open={open} onOpenChange={setOpen} title="Confirm" returnFocusTo={() => heading.current}>
          <button
            type="button"
            onClick={() => {
              setSaved(saves);
              setOpen(false);
            }}
          >
            Done
          </button>
        </Dialog>
      </>
    );
  }

  it("goes back to the control that opened the dialog", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Section saves={false} />);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toHaveFocus());
  });

  it("goes to returnFocusTo when that control is disabled by the time the dialog closes", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Section saves />);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Section" })).toHaveFocus());
  });
});
