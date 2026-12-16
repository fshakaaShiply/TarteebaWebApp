"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  FilterBar,
  LtrText,
  PageHeader,
  SearchField,
  Select,
  TabPanel,
  Tabs,
  type Column,
} from "@/components/admin";
import { fetchStaffUsers, type StaffUserQuery } from "@/lib/admin/endpoints";
import { formatDateTime } from "@/lib/admin/format";
import { useDebouncedValue } from "@/lib/admin/hooks";
import { adminKeys } from "@/lib/admin/keys";
import { useAdminSession } from "@/lib/admin/session";
import type { StaffUser } from "@/lib/admin/types";
import { userIdFromParams, usersQuery, usersTabFromParams, type UsersTab } from "@/lib/admin/users/url";
import { RequirePermission } from "../../_components/RequirePermission";
import { InviteUserDialog } from "./InviteUserDialog";
import { RecentActivityCard } from "./RecentActivityCard";
import { RolesPanel } from "./RolesPanel";
import { TwoFactorNowRequiredNotice } from "./TwoFactorNowRequiredNotice";
import { UserDrawer } from "./UserDrawer";
import { TwoFactorBadge, UserStatusBadge, useRoles } from "./shared";

const PER_PAGE = 25;
const TABS_ID = "a13";

const STATUSES = ["active", "suspended", "locked", "invited"] as const;
const TWO_FACTOR = ["on", "off", "setup_required"] as const;

/**
 * The tab and the open person live in the URL (`?tab=roles`, `?user=<id>`): the audit page and the security alerts link
 * here. Changes use history.replaceState, which Next keeps in step with useSearchParams (as the audit log's filters do).
 */
function useUsersUrl() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = usersTabFromParams(searchParams);
  const userId = userIdFromParams(searchParams);
  const write = useCallback(
    (nextTab: UsersTab, nextUser: number | null) => {
      const query = usersQuery(nextTab, nextUser);
      window.history.replaceState(null, "", query ? `${pathname}?${query}` : pathname);
    },
    [pathname],
  );
  return {
    tab,
    userId,
    setTab: (next: UsersTab) => write(next, null),
    openUser: (id: number) => write("users", id),
    closeUser: () => write("users", null),
  };
}

export function UsersScreen() {
  const t = useTranslations("admin.users");
  const url = useUsersUrl();
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState(false);

  return (
    <RequirePermission anyOf={["users.manage"]}>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <Button onClick={() => setInviting(true)} icon={<UserPlus aria-hidden className="size-4" />}>
            {t("invite")}
          </Button>
        }
      />
      {notice && <TwoFactorNowRequiredNotice scope="person" onDismiss={() => setNotice(false)} />}
      <Tabs
        id={TABS_ID}
        label={t("tabsLabel")}
        value={url.tab}
        onValueChange={(next) => url.setTab(next === "roles" ? "roles" : "users")}
        items={[
          { value: "users", label: t("tabs.users") },
          { value: "roles", label: t("tabs.roles") },
        ]}
      />
      <TabPanel id={TABS_ID} value={url.tab}>
        {url.tab === "users" ? <UsersTab userId={url.userId} onOpen={url.openUser} onClose={url.closeUser} /> : <RolesPanel />}
      </TabPanel>
      {inviting && <InviteUserDialog onClose={() => setInviting(false)} onCreated={(twoFactorNow) => twoFactorNow && setNotice(true)} />}
    </RequirePermission>
  );
}

function UsersTab({ userId, onOpen, onClose }: { userId: number | null; onOpen: (id: number) => void; onClose: () => void }) {
  const t = useTranslations("admin.users");
  const locale = useLocale();
  const { can } = useAdminSession();
  const roles = useRoles();
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [twoFactor, setTwoFactor] = useState("");
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(search.trim(), 300);

  const filters = { search: debouncedSearch, role, status, twoFactor, page, perPage: PER_PAGE };
  const list = useQuery({
    queryKey: adminKeys.staffUserList(filters),
    queryFn: () =>
      fetchStaffUsers({
        search: debouncedSearch,
        role,
        status: (STATUSES as readonly string[]).includes(status) ? (status as StaffUserQuery["status"]) : undefined,
        twoFactor: (TWO_FACTOR as readonly string[]).includes(twoFactor) ? (twoFactor as StaffUserQuery["twoFactor"]) : undefined,
        page,
        perPage: PER_PAGE,
      }),
    placeholderData: keepPreviousData,
  });

  // The people listed under their own roles' labels (the API's, in the current language).
  const columns: Column<StaffUser>[] = useMemo(
    () => [
      {
        id: "name",
        header: t("columns.name"),
        cell: (u) => (
          <div className="flex flex-col">
            <span className="font-bold text-ink-900">{u.name}</span>
            <LtrText className="text-xs text-ink-600">{u.email}</LtrText>
          </div>
        ),
      },
      {
        id: "roles",
        header: t("columns.roles"),
        cell: (u) => (u.role_labels.length ? u.role_labels.join(t("listSeparator")) : <span className="text-ink-600">—</span>),
      },
      { id: "2fa", header: t("columns.twoFactor"), cell: (u) => <TwoFactorBadge user={u} /> },
      {
        id: "lastLogin",
        header: t("columns.lastLogin"),
        cell: (u) =>
          u.last_login_at ? (
            formatDateTime(u.last_login_at, locale)
          ) : u.invitation_pending ? (
            <span className="text-ink-600">{t("invitationPending")}</span>
          ) : (
            <span className="text-ink-600">{t("never")}</span>
          ),
      },
      { id: "status", header: t("columns.status"), cell: (u) => <UserStatusBadge user={u} /> },
      {
        id: "actions",
        header: <span className="sr-only">{t("columns.actions")}</span>,
        className: "text-end",
        cell: (u) => (
          <Button variant="ghost" size="sm" onClick={() => onOpen(u.id)} aria-label={t("manageLabel", { name: u.name })}>
            {t("manage")}
          </Button>
        ),
      },
    ],
    [t, locale, onOpen],
  );

  const filtered = search !== "" || role !== "" || status !== "" || twoFactor !== "";
  const reset = () => {
    setSearch("");
    setRole("");
    setStatus("");
    setTwoFactor("");
    setPage(1);
  };
  const onFilter = (set: (value: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    setPage(1);
  };

  return (
    <>
      <Card>
        <FilterBar canReset={filtered} onReset={reset}>
          <SearchField
            label={t("search")}
            placeholder={t("searchPlaceholder")}
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
          />
          <Select
            label={t("filters.role")}
            placeholder={t("filters.allRoles")}
            value={role}
            onChange={onFilter(setRole)}
            options={(roles.data ?? []).map((r) => ({ value: r.name, label: r.label }))}
            containerClassName="min-w-[180px]"
          />
          <Select
            label={t("filters.status")}
            placeholder={t("filters.allStatuses")}
            value={status}
            onChange={onFilter(setStatus)}
            options={STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))}
            containerClassName="min-w-[160px]"
          />
          <Select
            label={t("filters.twoFactor")}
            placeholder={t("filters.anyTwoFactor")}
            value={twoFactor}
            onChange={onFilter(setTwoFactor)}
            options={TWO_FACTOR.map((v) => ({ value: v, label: t(`filters.twoFactorOptions.${v}`) }))}
            containerClassName="min-w-[180px]"
          />
        </FilterBar>

        <DataTable
          caption={t("tableCaption")}
          columns={columns}
          rows={list.data?.data}
          getRowId={(u) => u.id}
          loading={list.isPending}
          fetching={list.isFetching && !list.isPending}
          error={list.error}
          onRetry={() => void list.refetch()}
          empty={<EmptyState title={filtered ? t("noMatches") : t("empty")} />}
          pagination={list.data ? { meta: list.data.meta, onPageChange: setPage } : undefined}
        />
      </Card>

      {can("audit.view") && <RecentActivityCard />}
      {userId !== null && <UserDrawer key={userId} userId={userId} initial={list.data?.data.find((u) => u.id === userId)} onClose={onClose} />}
    </>
  );
}
