import { Suspense } from "react";
import type { Metadata } from "next";
import { PatientsView } from "./view";

export const metadata: Metadata = {
  title: "My Patients",
};

export default function DoctorPatientsPage() {
  return (
    <Suspense>
      <PatientsView />
    </Suspense>
  );
}
