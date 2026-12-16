import type { Ok } from "../schemaTypes";

/*
 * A13 audit log payloads, typed by the generated schema (GET /admin/audit-logs, /admin/audit-logs/{id} and
 * /admin/audit-logs/filters; Audit module, API slice A3). Labels of actions, fields, values and record types come from
 * the API in the request language: the web never translates a code.
 */

export type AuditList = Ok<"admin.audit.audit-logs.index">;
export type AuditRow = AuditList["data"][number];
export type AuditMeta = AuditList["meta"];
export type AuditDetail = Ok<"admin.audit.audit-logs.show">["data"];
export type AuditChange = AuditDetail["changes"][number];
export type AuditChangeKind = AuditChange["kind"];
/** One side of a change: `raw` is the stored (masked) JSON, `text` and `format` are what a screen renders. */
export type AuditValueData = NonNullable<AuditChange["before"]>;
export type AuditValueFormat = AuditValueData["format"];
export type AuditFilterOptions = Ok<"admin.audit.audit-logs.filters">["data"];
export type AuditActionOption = AuditFilterOptions["actions"][number];
/** The A02 link shape {list, path, params} the API gives for a person or a record (null when the viewer may not open it). */
export type AuditLink = AuditRow["actor"]["link"];
export type AuditSubject = NonNullable<AuditRow["subject"]>;
