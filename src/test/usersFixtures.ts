import type { Permission, Role, StaffUser } from "@/lib/admin/types";

/* Shapes as GET /admin/staff-users, /admin/roles and /admin/permissions answer them (API A2 contract §1, English). */

const CAN = {
  edit: true,
  suspend: true,
  activate: false,
  change_roles: true,
  change_permissions: true,
  resend_invitation: false,
  reset_password: true,
  reset_two_factor: true,
  sign_out: true,
};

export function staffUser(overrides: Omit<Partial<StaffUser>, "can"> & { can?: Partial<StaffUser["can"]> } = {}): StaffUser {
  const { can, ...rest } = overrides;
  return {
    id: 7,
    name: "Dima",
    email: "dima@tarteeba.test",
    phone: "+971501112222",
    locale: "en",
    status: "active",
    roles: ["hr"],
    role_labels: ["Human resources"],
    direct_permissions: [],
    two_factor_enabled: true,
    two_factor_required: false,
    locked_until: null,
    last_login_at: "2026-10-23T08:00:00Z",
    invitation_pending: false,
    invited_at: null,
    password_set_at: "2026-10-01T08:00:00Z",
    password_reset_pending: false,
    created_at: "2026-10-01T08:00:00Z",
    version: 3,
    is_self: false,
    ...rest,
    can: { ...CAN, ...can },
  };
}

export function role(overrides: Partial<Role> = {}): Role {
  return {
    name: "hr",
    label: "Human resources",
    labels: { ar: "الموارد البشرية", en: "Human resources" },
    description: null,
    is_system: false,
    is_seeded: true,
    is_immutable: false,
    receives_notifications: true,
    requires_two_factor: false,
    permissions: ["workers.view"],
    users_count: 2,
    active_users_count: 2,
    version: 1,
    ...overrides,
  };
}

export const customRole = role({
  name: "custom_night_shift",
  label: "Night shift",
  labels: { ar: "المناوبة الليلية", en: "Night shift" },
  description: { ar: null, en: "Answers the phone after 20:00" },
  is_seeded: false,
  receives_notifications: false,
  permissions: ["bookings.view"],
  users_count: 3,
  active_users_count: 2,
  version: 4,
});

export const roles: Role[] = [
  role({ name: "system_admin", label: "System administrator", labels: { ar: "مدير النظام", en: "System administrator" }, is_system: true, is_immutable: true, permissions: ["bookings.view", "workers.view", "refunds.create", "users.manage", "audit.view"], users_count: 1, active_users_count: 1 }),
  role(),
  role({ name: "accountant", label: "Accountant", labels: { ar: "المحاسب", en: "Accountant" }, requires_two_factor: true, permissions: ["refunds.create", "payments.view"], users_count: 1, active_users_count: 1 }),
  customRole,
];

export const permissions: Permission[] = [
  { name: "bookings.view", group: "bookings", label: "View bookings", reserved_for: [], sensitive: false },
  { name: "workers.view", group: "workers", label: "View cleaners", reserved_for: [], sensitive: false },
  { name: "capacity.override", group: "capacity", label: "Override capacity", reserved_for: [], sensitive: false },
  { name: "refunds.create", group: "refunds", label: "Create refunds", reserved_for: [], sensitive: true },
  { name: "payments.view", group: "payments", label: "View payments", reserved_for: [], sensitive: false },
  { name: "users.manage", group: "users", label: "Manage users", reserved_for: ["system_admin"], sensitive: false },
  { name: "audit.view", group: "audit", label: "View the audit log", reserved_for: ["system_admin"], sensitive: false },
];
