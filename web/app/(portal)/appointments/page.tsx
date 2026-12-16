import { Suspense } from "react";
import type { Metadata } from "next";
import { AppointmentsView } from "./view";

export const metadata: Metadata = {
  title: "Appointments & Escrow",
};

export default function AppointmentsPage() {
  return (
    <Suspense>
      <AppointmentsView />
    </Suspense>
  );
}
