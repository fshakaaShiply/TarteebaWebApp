import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "@/test/render";
import { AuditTrailLink } from "./AuditTrailLink";

describe("AuditTrailLink (P6-A43)", () => {
  it("opens the log filtered to the record, for audit.view", () => {
    renderWithProviders(<AuditTrailLink subjectType="booking" subjectId={41} name="TRB-AB12CD" />, { permissions: ["audit.view"] });
    const link = screen.getByRole("link", { name: "Change history of TRB-AB12CD" });
    expect(link).toHaveAttribute("href", "/admin/audit?subject_type=booking&subject_id=41");
    expect(link).toHaveTextContent("Change history");
  });

  it("carries a setting key as the record id", () => {
    renderWithProviders(<AuditTrailLink subjectType="setting" subjectId="auth.staff_idle_timeout_minutes" />, { permissions: ["audit.view"] });
    expect(screen.getByRole("link", { name: "Change history" })).toHaveAttribute("href", "/admin/audit?subject_type=setting&subject_id=auth.staff_idle_timeout_minutes");
  });

  it("is hidden without audit.view, and outside a signed-in panel", () => {
    const { unmount } = renderWithProviders(<AuditTrailLink subjectType="booking" subjectId={41} />, { permissions: ["bookings.view", "reports.export"] });
    expect(screen.queryByRole("link")).toBeNull();
    unmount();
    renderWithProviders(<AuditTrailLink subjectType="booking" subjectId={41} />);
    expect(screen.queryByRole("link")).toBeNull();
  });
});
