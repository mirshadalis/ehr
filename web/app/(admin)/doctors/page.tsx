import type { Metadata } from "next";
import { DoctorsDirectoryView } from "./view";

export const metadata: Metadata = {
  title: "Doctor Directory",
};

export default function DoctorsPage() {
  return <DoctorsDirectoryView />;
}
