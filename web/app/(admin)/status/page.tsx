import type { Metadata } from "next";
import { StatusView } from "./view";

export const metadata: Metadata = {
  title: "System Health",
};

export default function StatusPage() {
  return <StatusView />;
}
