import type { Metadata } from "next";
import { RecordsView } from "./view";

export const metadata: Metadata = {
  title: "Encrypted Records",
};

export default function RecordsPage() {
  return <RecordsView />;
}
