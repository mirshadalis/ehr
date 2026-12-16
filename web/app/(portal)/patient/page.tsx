import { redirect } from "next/navigation";

export default function LegacyPatientAnalyticsRedirect() {
  redirect("/doctor/analytics");
}
