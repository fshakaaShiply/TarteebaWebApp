import { navMetadata } from "../../_components/metadata";
import { AuditScreen } from "./AuditScreen";

export const generateMetadata = () => navMetadata("audit");

// A13 audit log (spec §17, P6 admin design §6.1; audit.view): the list, its filters in the URL, one entry with its differences.
export default function AuditPage() {
  return <AuditScreen />;
}
