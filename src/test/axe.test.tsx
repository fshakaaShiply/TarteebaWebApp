import { render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { expectNoAxeViolations, blockingViolations, runAxe } from "./axe";

describe("the axe helper (P6-U07)", () => {
  it("passes clean markup", async () => {
    render(
      <main>
        <h1>Title</h1>
        <button type="button">Save</button>
        {createElement("img", { src: "/x.png", alt: "A cleaner" })}
        <label>
          Name <input />
        </label>
      </main>,
    );
    await expectNoAxeViolations("clean");
  });

  it("fails an image without alt and a button without a name (the wrong examples)", async () => {
    render(
      <div>
        {/* Made by createElement: the wrong example is the point, and the lint rule would stop it in JSX. */}
        {createElement("img", { src: "/x.png" })}
        <button type="button" />
      </div>,
    );
    const { open } = blockingViolations(await runAxe(), "wrong");
    expect(open.map((v) => v.id).sort()).toEqual(["button-name", "image-alt"]);
    await expect(expectNoAxeViolations("wrong")).rejects.toThrow(/image-alt|button-name/);
  });

  it("lets a waiver of the same name and rule pass, and nothing else", async () => {
    render(createElement("img", { src: "/x.png" }));
    const waivers = [{ rule: "image-alt", name: "waived", reason: "a test of the waivers" }];
    await expectNoAxeViolations("waived", { waivers });
    await expect(expectNoAxeViolations("another name", { waivers })).rejects.toThrow(/image-alt/);
  });

  it("fails a waiver that covers nothing any more, and a waiver without a reason", async () => {
    render(<button type="button">Save</button>);
    await expect(expectNoAxeViolations("stale", { waivers: [{ rule: "image-alt", name: "stale", reason: "was needed once" }] })).rejects.toThrow(/no longer match/);
    expect(() => blockingViolations({ violations: [] }, "x", [{ rule: "image-alt", name: "x", reason: " " }])).toThrow(/no reason/);
  });

  it("does not fail on a moderate finding", async () => {
    // Two <main> landmarks: moderate (landmark-no-duplicate-main).
    render(
      <>
        <main>
          <p>a</p>
        </main>
        <main>
          <p>b</p>
        </main>
      </>,
    );
    const results = await expectNoAxeViolations("moderate");
    expect(results.violations.some((v) => v.impact === "moderate")).toBe(true);
  });

  it("checks a dialog in a portal, because it looks at the whole document", async () => {
    const portal = document.createElement("div");
    document.body.append(portal);
    portal.innerHTML = '<div role="dialog"><button type="button"></button></div>';
    await expect(expectNoAxeViolations("portal")).rejects.toThrow(/aria-dialog-name/);
    portal.remove();
  });
});
