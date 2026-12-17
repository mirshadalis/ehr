import type { Metadata } from "next";
import { RolesView } from "./view";

export const metadata: Metadata = {
  title: "Roles & Platform Access",
};

export default function RolesPage() {
  return <RolesView />;
}
