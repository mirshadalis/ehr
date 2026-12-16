import type { Metadata } from "next";
import { VitalsView } from "./view";

export const metadata: Metadata = {
  title: "Sample Vitals",
};

export default function VitalsPage() {
  return <VitalsView />;
}
