import type { NavGroup } from "@/types";
import {
  Activity,
  BarChart3,
  CalendarClock,
  FileText,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  ScrollText,
  Share2,
  ShieldCheck,
  Stethoscope,
  User,
  UserCheck,
} from "lucide-react";

// Patient Portal (MyChart-style): personal records, vitals, doctors, sharing, appointments — NO clinical analytics
export const patientNavigation: NavGroup[] = [
  {
    label: "Health Portal",
    items: [
      { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { title: "Medical Records", href: "/records", icon: FileText },
      { title: "Appointments", href: "/appointments", icon: CalendarClock },
      { title: "My Vitals", href: "/vitals", icon: HeartPulse },
    ],
  },
  {
    label: "Care Team",
    items: [
      { title: "Find Doctors", href: "/doctors", icon: UserCheck },
      { title: "Sharing & Access", href: "/access", icon: Share2 },
    ],
  },
  {
    label: "Account",
    items: [
      { title: "Profile", href: "/profile", icon: User },
      { title: "Activity Logs", href: "/logs", icon: ScrollText },
    ],
  },
];

// Doctor Clinical Workstation: patient roster, SOAP charting, patient-wise clinical analytics, schedule
export const doctorNavigation: NavGroup[] = [
  {
    label: "Clinical",
    items: [
      { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { title: "My Patients", href: "/doctor", icon: Stethoscope },
      { title: "Patient Analytics", href: "/doctor/analytics", icon: BarChart3 },
      { title: "Schedule & Fees", href: "/appointments", icon: CalendarClock },
    ],
  },
  {
    label: "Account",
    items: [
      { title: "Profile", href: "/profile", icon: User },
      { title: "Activity Logs", href: "/logs", icon: ScrollText },
    ],
  },
];

// Hospital / Registry Administration
export const adminNavigation: NavGroup[] = [
  {
    label: "Administration",
    items: [
      { title: "Approvals & Disputes", href: "/admin", icon: ShieldCheck },
      { title: "Roles & Access", href: "/roles", icon: KeyRound },
      { title: "Appointment Calendar", href: "/appointments", icon: CalendarClock },
      { title: "Service Status", href: "/status", icon: Activity },
    ],
  },
  {
    label: "Account",
    items: [
      { title: "Profile", href: "/profile", icon: User },
      { title: "Activity Logs", href: "/logs", icon: ScrollText },
    ],
  },
];

export const pendingNavigation: NavGroup[] = [
  {
    label: "Menu",
    items: [
      { title: "Application", href: "/dashboard", icon: LayoutDashboard },
      { title: "Profile", href: "/profile", icon: User },
      { title: "Activity Logs", href: "/logs", icon: ScrollText },
    ],
  },
];

// Full route catalog used by Breadcrumb and sitemap.ts
export const navigation: NavGroup[] = [
  {
    label: "Portal",
    items: [
      { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { title: "Medical Records", href: "/records", icon: FileText },
      { title: "Find Doctors", href: "/doctors", icon: UserCheck },
      { title: "Sharing & Access", href: "/access", icon: Share2 },
      { title: "My Patients", href: "/doctor", icon: Stethoscope },
      { title: "Patient Analytics", href: "/doctor/analytics", icon: BarChart3 },
      { title: "Appointments", href: "/appointments", icon: CalendarClock },
      { title: "My Vitals", href: "/vitals", icon: HeartPulse },
      { title: "Administration", href: "/admin", icon: ShieldCheck },
      { title: "Roles & Access", href: "/roles", icon: KeyRound },
      { title: "Service Status", href: "/status", icon: Activity },
      { title: "Profile", href: "/profile", icon: User },
      { title: "Activity Logs", href: "/logs", icon: ScrollText },
    ],
  },
];
