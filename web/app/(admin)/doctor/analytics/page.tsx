import { Suspense } from "react";
import type { Metadata } from "next";
import { DoctorPatientAnalyticsView } from "./view";

export const metadata: Metadata = {
  title: "Patient Analytics",
};

export default function DoctorAnalyticsPage() {
  return (
    <Suspense>
      <DoctorPatientAnalyticsView />
    </Suspense>
  );
}
