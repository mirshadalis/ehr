import type { Metadata } from "next";
import { ActivityLogsView } from "./view";

export const metadata: Metadata = {
  title: "Activity Logs",
};

export default function LogsPage() {
  return <ActivityLogsView />;
}
