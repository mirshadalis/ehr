"use client";

import Link from "next/link";
import { ArrowRight, CalendarDays, ShieldCheck } from "lucide-react";
import { DoctorDashboardSection } from "@/components/ehr/doctor-dashboard-section";
import { PatientDashboardSection } from "@/components/ehr/patient-dashboard-section";
import { SessionGate } from "@/components/ehr/session-gate";
import { useEhr } from "@/components/providers/ehr-provider";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";

export function DashboardView() {
  return (
    <SessionGate>
      <DashboardWorkspace />
    </SessionGate>
  );
}

function DashboardWorkspace() {
  const { isActiveDoctor, isActiveAdmin } = useEhr();

  if (isActiveAdmin) {
    return (
      <Card className="max-w-xl">
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <CardTitle>Administration</CardTitle>
          </div>
          <CardDescription>
            Review platform analytics, doctor applications, appointment schedules, and disputed
            escrow bookings.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Link href="/admin">
            <Button>
              Open Admin Dashboard
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
          <Link href="/appointments">
            <Button variant="outline">
              <CalendarDays className="h-4 w-4" />
              Appointment Calendar
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (isActiveDoctor) {
    return <DoctorDashboardSection />;
  }

  return <PatientDashboardSection />;
}
