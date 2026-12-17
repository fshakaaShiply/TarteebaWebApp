import { navMetadata } from "../../_components/metadata";
import { ReportsScreen } from "./ReportsScreen";

export const generateMetadata = () => navMetadata("reports");

// A12: the reports page (GET /admin/reports/definitions and /admin/reports/{domain}); the tab, period and filters are in the URL.
export default function ReportsPage() {
  return <ReportsScreen />;
}
