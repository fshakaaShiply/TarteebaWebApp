import userEvent from "@testing-library/user-event";
import { screen } from "@testing-library/react";
import { describe, it, vi } from "vitest";
import { expectNoAxeViolations } from "@/test/axe";
import { renderWithProviders } from "@/test/render";
import { Button, ButtonLink, IconButton } from "./Button";
import { ChipsInput } from "./ChipsInput";
import { DataTable } from "./DataTable";
import { ConfirmDialog, Dialog, Drawer } from "./Dialog";
import { Checkbox, CheckboxGroup, Select, TextArea, TextField } from "./Field";
import { FilterBar, SearchField } from "./FilterBar";
import { Card, Notice, PageHeader } from "./Layout";
import { MoneyField } from "./MoneyField";
import { EmptyState, ErrorState, LoadingBlock, PermissionDenied } from "./States";
import { StarRating } from "./StarRating";
import { StatusBadge } from "./StatusBadge";
import { Switch } from "./Switch";
import { TabPanel, Tabs } from "./Tabs";

// axe on the shared components in both languages and in their states (P6-U07, ux.md §3.10 W8). A component that gains
// a violation fails here before any screen built from it does. Colour contrast is not judged in jsdom: see contrast.test.ts.

type Row = { id: number; name: string };
const rows: Row[] = [
  { id: 1, name: "Rosa" },
  { id: 2, name: "Maria" },
];

describe.each(["en", "ar"] as const)("shared components (%s)", (locale) => {
  it("fields: text, money, text area, select, checkboxes, switch, chips, search", async () => {
    renderWithProviders(
      <form>
        <TextField label="Phone" hint="Digits only" />
        <TextField label="Email" error="Enter a valid email" />
        <TextField label="Required" required />
        <MoneyField label="Amount" hint="In dirhams" />
        <TextArea label="Note" hint="Up to 500 characters" />
        <Select label="Zone" placeholder="Choose" options={[{ value: "a", label: "Marina" }, { value: "b", label: "Downtown" }]} />
        <Checkbox label="Send a copy" description="By e-mail" />
        <CheckboxGroup legend="Roles" hint="At least one" error="Choose a role">
          <Checkbox label="Manager" />
          <Checkbox label="Dispatcher" />
        </CheckboxGroup>
        <Switch label="Active" description="Shown to customers" checked onCheckedChange={vi.fn()} />
        <ChipsInput label="Exceptions" value={["weather_alert"]} onChange={vi.fn()} />
        <FilterBar canReset onReset={vi.fn()}>
          <SearchField label="Search" value="" onChange={vi.fn()} placeholder="Name or reference" />
        </FilterBar>
      </form>,
      { locale },
    );
    await expectNoAxeViolations(`fields-${locale}`);
  });

  it("buttons, links and icon buttons", async () => {
    renderWithProviders(
      <div>
        <Button>Save</Button>
        <Button variant="danger" loading>
          Delete
        </Button>
        <Button variant="outline" disabled>
          Later
        </Button>
        <ButtonLink href="/admin/bookings">Bookings</ButtonLink>
        <IconButton label="Remove tier 1">×</IconButton>
      </div>,
      { locale },
    );
    await expectNoAxeViolations(`buttons-${locale}`);
  });

  it("layout, notices, states and badges", async () => {
    renderWithProviders(
      <main>
        <PageHeader title="Bookings" subtitle="All of them" actions={<Button>New</Button>} />
        <Card title="Details">
          <p>Body</p>
        </Card>
        <Notice tone="warning" title="Careful">
          Read this
        </Notice>
        <Notice tone="danger" role="alert">
          It failed
        </Notice>
        <EmptyState title="Nothing here" body="Try another filter" />
        <ErrorState onRetry={vi.fn()} />
        <PermissionDenied />
        <LoadingBlock />
        <StatusBadge tone="success">Paid</StatusBadge>
        <StarRating value={4} showValue />
        <StarRating value={4.3} count={12} showValue />
        <StarRating value={null} />
      </main>,
      { locale },
    );
    await expectNoAxeViolations(`layout-${locale}`);
  });

  it("tabs", async () => {
    renderWithProviders(
      <div>
        <Tabs id="t" label="Sections" value="a" onValueChange={vi.fn()} items={[{ value: "a", label: "General" }, { value: "b", label: "History" }]} />
        <TabPanel id="t" value="a">
          <p>General</p>
        </TabPanel>
      </div>,
      { locale },
    );
    await expectNoAxeViolations(`tabs-${locale}`);
  });

  it("a table with rows, with its loading skeleton, empty and error states, and paging", async () => {
    const columns = [
      { id: "id", header: "No.", cell: (r: Row) => r.id },
      { id: "name", header: "Name", cell: (r: Row) => r.name },
    ];
    const meta = { current_page: 2, per_page: 2, total: 6, last_page: 3 };
    renderWithProviders(
      <div>
        <DataTable caption="Workers" columns={columns} rows={rows} getRowId={(r) => r.id} pagination={{ meta, onPageChange: vi.fn() }} />
        <DataTable caption="Loading" columns={columns} rows={undefined} loading getRowId={(r) => r.id} />
        <DataTable caption="Empty" columns={columns} rows={[]} getRowId={(r) => r.id} />
        <DataTable caption="Failed" columns={columns} rows={undefined} error={new Error("x")} onRetry={vi.fn()} getRowId={(r) => r.id} />
      </div>,
      { locale },
    );
    await expectNoAxeViolations(`table-${locale}`);
  });

  it("a dialog, a confirmation and a drawer", async () => {
    renderWithProviders(
      <>
        <Dialog open onOpenChange={vi.fn()} title="Edit" description="Change the name" footer={<Button>Save</Button>}>
          <TextField label="Name" />
        </Dialog>
      </>,
      { locale },
    );
    await expectNoAxeViolations(`dialog-${locale}`);
  });

  it("a confirmation dialog with a field", async () => {
    renderWithProviders(
      <ConfirmDialog open onOpenChange={vi.fn()} title="Delete it?" description="This cannot be undone" confirmLabel="Delete" tone="danger" onConfirm={vi.fn()}>
        <TextArea label="Reason" />
      </ConfirmDialog>,
      { locale },
    );
    await expectNoAxeViolations(`confirm-${locale}`);
  });

  it("a drawer", async () => {
    renderWithProviders(
      <Drawer open onOpenChange={vi.fn()} title="Details" description="Everything about it">
        <p>Body</p>
      </Drawer>,
      { locale },
    );
    await expectNoAxeViolations(`drawer-${locale}`);
  });
});

describe("a dialog after its first interaction", () => {
  it("still has no violation with focus inside and an error shown", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <Dialog open onOpenChange={vi.fn()} title="Edit">
        <TextField label="Name" error="Enter a name" />
      </Dialog>,
    );
    await user.tab();
    screen.getByRole("textbox", { name: /Name/ });
    await expectNoAxeViolations("dialog-error");
  });
});
