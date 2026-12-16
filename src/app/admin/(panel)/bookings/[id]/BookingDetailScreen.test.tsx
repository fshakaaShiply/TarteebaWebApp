import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { bookingDetail, serviceOptions, zoneOptions } from "@/test/bookingFixtures";
import { renderWithProviders } from "@/test/render";
import { BookingDetailScreen } from "./BookingDetailScreen";

const api = { fetchBooking: vi.fn() };
vi.mock("@/lib/admin/endpoints", () => ({
  fetchBooking: (...a: unknown[]) => api.fetchBooking(...a),
  fetchVisitCandidates: async () => ({ visit: null, candidates: [] }),
  fetchRefundsByPhone: async () => [],
  fetchZoneOptions: async () => zoneOptions,
  fetchServiceOptions: async () => serviceOptions,
}));

describe("A13 activity link on a booking (P6-A43)", () => {
  beforeEach(() => {
    api.fetchBooking.mockReset();
    api.fetchBooking.mockResolvedValue(bookingDetail());
  });

  it("opens the booking's change history for audit.view, and is hidden without it", async () => {
    const booking = bookingDetail();
    const { unmount } = renderWithProviders(<BookingDetailScreen id={String(booking.id)} />, { permissions: ["bookings.view", "audit.view"] });
    const link = await screen.findByRole("link", { name: `Change history of ${booking.reference}` });
    expect(link).toHaveAttribute("href", `/admin/audit?subject_type=booking&subject_id=${booking.id}`);
    unmount();
    renderWithProviders(<BookingDetailScreen id={String(booking.id)} />, { permissions: ["bookings.view"] });
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: /Change history/ })).toBeNull();
  });
});
