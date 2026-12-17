"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { motion, useMotionValueEvent, useScroll } from "framer-motion";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FileLock2,
  HeartPulse,
  KeyRound,
  Moon,
  ShieldCheck,
  Stethoscope,
  Sun,
  Users,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useEhr } from "@/components/providers/ehr-provider";
import { AddressChip } from "@/components/ehr/tx-badge";
import {
  AnimatedCounter,
  BackToTopButton,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CursorAura,
  Magnetic,
  MotionFade,
  ScrollProgressBar,
  ScrollReveal,
  ScrollStagger,
  ScrollStaggerItem,
  SmoothScrollProvider,
  SpotlightCard,
  TiltCard,
  Tooltip,
  useSmoothScroll,
} from "@/components/ui";
import { LogoMark } from "@/components/ui/logo";
import { siteConfig } from "@/config/site";
import { axisTick, tooltipProps } from "@/lib/chart-theme";
import { contractDeployments } from "@/lib/ehr/wallet-encryption";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "#analytics", label: "Analytics" },
  { href: "#workflow", label: "How It Works" },
  { href: "#roles", label: "Portals" },
  { href: "#contracts", label: "Contracts" },
] as const;

const VITALS_PREVIEW = [
  { date: "Apr 12", steps: 11596, sleepMin: 441, meanBpm: 63.2, maxBpm: 98, restingBpm: 56.3 },
  { date: "Apr 13", steps: 4832, sleepMin: 455, meanBpm: 62.7, maxBpm: 77, restingBpm: 51.0 },
  { date: "Apr 14", steps: 17022, sleepMin: 357, meanBpm: 68.1, maxBpm: 96, restingBpm: 57.3 },
  { date: "Apr 15", steps: 16556, sleepMin: 377, meanBpm: 65.5, maxBpm: 102, restingBpm: 55.3 },
  { date: "Apr 16", steps: 5771, sleepMin: 651, meanBpm: 66.2, maxBpm: 82, restingBpm: 58.3 },
  { date: "Apr 17", steps: 655, sleepMin: 350, meanBpm: 62.2, maxBpm: 79, restingBpm: 56.0 },
  { date: "Apr 18", steps: 3727, sleepMin: 520, meanBpm: 65.6, maxBpm: 78, restingBpm: 57.7 },
];

const MONTHLY_APPOINTMENT_STATS = [
  { month: "Jan", completed: 110, ongoing: 65, rescheduled: 42 },
  { month: "Feb", completed: 128, ongoing: 74, rescheduled: 54 },
  { month: "Mar", completed: 152, ongoing: 98, rescheduled: 72 },
  { month: "Apr", completed: 146, ongoing: 92, rescheduled: 68 },
  { month: "May", completed: 185, ongoing: 114, rescheduled: 95 },
  { month: "Jun", completed: 92, ongoing: 54, rescheduled: 38 },
  { month: "Jul", completed: 124, ongoing: 68, rescheduled: 48 },
  { month: "Aug", completed: 138, ongoing: 82, rescheduled: 58 },
  { month: "Sep", completed: 178, ongoing: 110, rescheduled: 88 },
  { month: "Oct", completed: 168, ongoing: 104, rescheduled: 82 },
  { month: "Nov", completed: 140, ongoing: 84, rescheduled: 60 },
  { month: "Dec", completed: 132, ongoing: 78, rescheduled: 56 },
];

const DEPARTMENT_DONUT = [
  { name: "Cardiology", value: 214, color: "#6DA6F2" },
  { name: "Internal Med", value: 150, color: "#5C60CC" },
  { name: "Endocrinology", value: 121, color: "#9B51B6" },
  { name: "Primary Care", value: 153, color: "#00D3C7" },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    icon: FileLock2,
    tone: "bg-[#2E37A4] text-white",
    spotlight: "rgb(46 55 164 / 0.14)",
    title: "Encrypt in browser",
    detail: "Files seal locally with AES-256-GCM before upload. Raw keys remain strictly in browser memory.",
  },
  {
    step: "02",
    icon: KeyRound,
    tone: "bg-[#06AED4] text-white",
    spotlight: "rgb(6 174 212 / 0.15)",
    title: "Anchor digest on-chain",
    detail: "The SHA-256 ciphertext hash records on EHRRegistry (Base Sepolia) for tamper-evident verification.",
  },
  {
    step: "03",
    icon: Users,
    tone: "bg-[#27AE60] text-white",
    spotlight: "rgb(39 174 96 / 0.14)",
    title: "Share with X25519 keys",
    detail: "Grant time-bounded doctor access on-chain, wrap individual record keys, and revoke anytime.",
  },
  {
    step: "04",
    icon: CalendarClock,
    tone: "bg-[#EF1E1E] text-white",
    spotlight: "rgb(239 30 30 / 0.12)",
    title: "Book with escrow",
    detail: "Verified doctors publish 30-minute slots; patients book with 24h free cancellation and dispute escrow.",
  },
];

const ROLE_CARDS = [
  {
    icon: HeartPulse,
    iconBg: "bg-[#2E37A4] text-white",
    spotlight: "rgb(46 55 164 / 0.13)",
    role: "Patient Portal",
    badge: "Personal Vault",
    badgeVariant: "default" as const,
    summary: "Own your longitudinal health records, manage doctor permissions, and book 30-min consultations.",
    points: [
      "Client-side AES-256-GCM uploads with instant local decryption",
      "Searchable doctor picker with time-limited access windows",
      "Personal Fitbit vitals tracker and escrow booking",
    ],
  },
  {
    icon: Stethoscope,
    iconBg: "bg-[#06AED4] text-white",
    spotlight: "rgb(6 174 212 / 0.14)",
    role: "Doctor Clinic Desk",
    badge: "Clinical EHR",
    badgeVariant: "info" as const,
    summary: "Chart structured SOAP encounters, analyze patient-wise vitals & labs, and manage clinic slots.",
    points: [
      "Patient-wise clinical analytics (BP, HR, HbA1c, LDL, meds)",
      "1-click SOAP encounter templates & e-Prescription writer",
      "On-chain consultation fees, 30-min availability & claims",
    ],
  },
  {
    icon: ShieldCheck,
    iconBg: "bg-[#27AE60] text-white",
    spotlight: "rgb(14 147 132 / 0.14)",
    role: "Admin Governance",
    badge: "Registry Admin",
    badgeVariant: "success" as const,
    summary: "Monitor clinic operations, verify physician registrations, and resolve escrow disputes.",
    points: [
      "Full platform analytics, clinician roster & verification queue",
      "Verify or suspend doctor credentials on Base Sepolia",
      "Resolve disputed appointments & inspect service health",
    ],
  },
];

export function LandingView() {
  return (
    <SmoothScrollProvider>
      <LandingContent />
    </SmoothScrollProvider>
  );
}

function LandingContent() {
  const { resolvedTheme, setTheme } = useTheme();
  const { authenticated, profile } = useEhr();
  const { scrollTo } = useSmoothScroll();
  const { scrollY } = useScroll();
  const [chartMode, setChartMode] = useState<"activity" | "heart">("activity");
  const [hoveredNav, setHoveredNav] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);

  useMotionValueEvent(scrollY, "change", (latest) => {
    setScrolled(latest > 18);
  });

  const portalHref = profile?.role === "ADMIN" ? "/admin" : "/dashboard";

  const stats = useMemo(() => {
    const avgSteps = Math.round(
      VITALS_PREVIEW.reduce((sum, d) => sum + d.steps, 0) / VITALS_PREVIEW.length,
    );
    const totalDept = DEPARTMENT_DONUT.reduce((s, d) => s + d.value, 0);
    return { avgSteps, totalDept };
  }, []);

  return (
    <div className="clinical-hero-bg relative flex min-h-screen flex-col">
      <ScrollProgressBar />
      <CursorAura />
      <BackToTopButton />

      {/* Sticky Glass Header with Scroll Elevation & Sliding Nav Pill */}
      <header
        className={cn(
          "sticky top-0 z-30 border-b transition-all duration-300",
          scrolled
            ? "border-border bg-card/90 shadow-dropdown backdrop-blur-md"
            : "border-border/70 bg-card/80 backdrop-blur-sm",
        )}
      >
        <div className="mx-auto flex h-[60px] max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-7">
            <Link
              href="/"
              aria-label="EHR home"
              className="transition-transform duration-200 hover:scale-[1.02]"
            >
              <LogoMark />
            </Link>
            <nav
              aria-label="Primary sections"
              onMouseLeave={() => setHoveredNav(null)}
              className="hidden items-center gap-1 text-[13px] font-medium text-muted-foreground md:flex"
            >
              {NAV_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onMouseEnter={() => setHoveredNav(item.href)}
                  onClick={(e) => {
                    e.preventDefault();
                    scrollTo(item.href, -76);
                  }}
                  className="relative rounded-md px-3 py-1.5 transition-colors hover:text-foreground"
                >
                  {hoveredNav === item.href && (
                    <motion.span
                      layoutId="landing-nav-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 32 }}
                      className="absolute inset-0 -z-10 rounded-md bg-accent/80 dark:bg-[#090C2A]"
                    />
                  )}
                  {item.label}
                </a>
              ))}
              <Link
                href="/status"
                onMouseEnter={() => setHoveredNav("/status")}
                className="relative inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors hover:text-foreground"
              >
                {hoveredNav === "/status" && (
                  <motion.span
                    layoutId="landing-nav-pill"
                    transition={{ type: "spring", stiffness: 420, damping: 32 }}
                    className="absolute inset-0 -z-10 rounded-md bg-accent/80 dark:bg-[#090C2A]"
                  />
                )}
                <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
                Status
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/test"
              className="hidden rounded-[5px] border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground shadow-card transition-all duration-200 hover:-translate-y-[1px] hover:border-primary/35 hover:bg-muted sm:inline-block"
            >
              Offline Demo
            </Link>
            <Tooltip content={resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode"} side="bottom">
              <button
                type="button"
                onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground shadow-card transition-all duration-200 hover:-translate-y-[1px] hover:border-primary/35 hover:bg-muted hover:text-primary active:scale-95"
                aria-label="Toggle theme"
              >
                <Sun className="hidden h-4 w-4 dark:block" />
                <Moon className="h-4 w-4 dark:hidden" />
              </button>
            </Tooltip>

            <Magnetic strength={4}>
              {authenticated ? (
                <Link href={portalHref}>
                  <Button variant="gradient">Open Portal</Button>
                </Link>
              ) : (
                <Link href="/login">
                  <Button>Sign In</Button>
                </Link>
              )}
            </Magnetic>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 space-y-16 px-4 py-10 sm:px-6 lg:py-14">
        {/* Hero Grid: Left Copy + Right Interactive 3D-Tilt Dashboard Preview */}
        <section className="grid items-center gap-8 lg:grid-cols-12">
          <MotionFade className="space-y-5 lg:col-span-5">
            <Badge variant="default" className="gap-1.5 px-2.5 py-1">
              <span className="h-2 w-2 animate-pulse rounded-full bg-success" />
              Base Sepolia Testnet · Chain 84532
            </Badge>

            <h1 className="text-3xl font-bold leading-[1.15] tracking-tight text-foreground sm:text-4xl">
              Medical records, doctor charting &amp; clinic appointments in one portal
            </h1>

            <p className="text-sm leading-relaxed text-muted-foreground">
              Encrypt clinical files in your browser with AES-256-GCM, anchor SHA-256 integrity
              proofs on Base Sepolia, track patient-wise vitals and lab trends, and book verified
              clinicians through smart-contract escrow.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {authenticated ? (
                <Magnetic>
                  <Link href={portalHref} className="group">
                    <Button size="lg">
                      Open Workspace
                      <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </Button>
                  </Link>
                </Magnetic>
              ) : (
                <>
                  <Magnetic>
                    <Link href="/login" className="group">
                      <Button size="lg">
                        Sign In with Wallet
                        <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                      </Button>
                    </Link>
                  </Magnetic>
                  <Magnetic>
                    <Link href="/test">
                      <Button size="lg" variant="gradient">
                        Try Demo Portal
                      </Button>
                    </Link>
                  </Magnetic>
                  <Link href="/register">
                    <Button size="lg" variant="outline">
                      Create Account
                    </Button>
                  </Link>
                </>
              )}
            </div>

            <div className="grid grid-cols-3 gap-3 border-t border-border pt-5">
              <div className="rounded-md p-1.5 transition-colors hover:bg-card/70">
                <p className="text-xl font-bold text-foreground">256-bit</p>
                <p className="text-2xs text-muted-foreground">AES-GCM encryption</p>
              </div>
              <div className="rounded-md p-1.5 transition-colors hover:bg-card/70">
                <p className="text-xl font-bold text-foreground">30 min</p>
                <p className="text-2xs text-muted-foreground">Escrow slots</p>
              </div>
              <div className="rounded-md p-1.5 transition-colors hover:bg-card/70">
                <p className="text-xl font-bold text-foreground">24 hr</p>
                <p className="text-2xs text-muted-foreground">Free cancellation</p>
              </div>
            </div>
          </MotionFade>

          {/* Right: Interactive Tilt Live Appointment Statistics Console Card */}
          <MotionFade delay={0.08} className="min-w-0 lg:col-span-7">
            <TiltCard maxTilt={2.6}>
              <Card className="overflow-hidden shadow-dropdown transition-colors hover:border-primary/30">
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <div>
                    <CardTitle>Appointment &amp; Clinical Statistics</CardTitle>
                    <CardDescription>Live clinic overview preview</CardDescription>
                  </div>
                  <Badge variant="outline">Monthly</Badge>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* 4 Interactive Summary Boxes */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-[6px] border border-border bg-muted/70 px-2.5 py-2 text-center transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:bg-card">
                      <p className="text-[11px] text-muted-foreground">All Visits</p>
                      <p className="mt-0.5 text-base font-bold text-foreground tabular-nums">
                        <AnimatedCounter value={6314} />
                      </p>
                    </div>
                    <div className="rounded-[6px] border border-border bg-muted/70 px-2.5 py-2 text-center transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:bg-card">
                      <p className="text-[11px] text-muted-foreground">Completed</p>
                      <p className="mt-0.5 text-base font-bold text-foreground tabular-nums">
                        <AnimatedCounter value={4578} />
                      </p>
                    </div>
                    <div className="rounded-[6px] border border-border bg-muted/70 px-2.5 py-2 text-center transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:bg-card">
                      <p className="text-[11px] text-muted-foreground">Ongoing</p>
                      <p className="mt-0.5 text-base font-bold text-foreground tabular-nums">
                        <AnimatedCounter value={1280} />
                      </p>
                    </div>
                    <div className="rounded-[6px] border border-border bg-muted/70 px-2.5 py-2 text-center transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:bg-card">
                      <p className="text-[11px] text-muted-foreground">Avg Steps</p>
                      <p className="mt-0.5 text-base font-bold text-foreground tabular-nums">
                        <AnimatedCounter value={stats.avgSteps} />
                      </p>
                    </div>
                  </div>

                  {/* Stacked Vertical Bar Chart */}
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={MONTHLY_APPOINTMENT_STATS} barSize={12}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                        <XAxis dataKey="month" tick={axisTick} axisLine={false} tickLine={false} />
                        <YAxis tick={axisTick} axisLine={false} tickLine={false} />
                        <RechartsTooltip {...tooltipProps} />
                        <Bar dataKey="completed" name="Completed" stackId="a" fill="#00D3C7" />
                        <Bar dataKey="ongoing" name="Ongoing" stackId="a" fill="#2F80ED" />
                        <Bar
                          dataKey="rescheduled"
                          name="Rescheduled"
                          stackId="a"
                          fill="#2E37A4"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-5 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#00D3C7]" />
                      Completed
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2F80ED]" />
                      Ongoing
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2E37A4]" />
                      Rescheduled
                    </span>
                  </div>
                </CardContent>
              </Card>
            </TiltCard>
          </MotionFade>
        </section>

        {/* Clinical Analytics Showcase (8/4 Bento with Scroll Reveal + Sliding Tab Indicator) */}
        <ScrollReveal>
          <section id="analytics" className="space-y-4 scroll-mt-20">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-xl font-bold tracking-tight text-foreground">
                  Patient-Wise Clinical Analytics
                </h2>
                <p className="text-xs text-muted-foreground">
                  Clinicians decrypt granted patient records locally to inspect vitals, sleep, heart
                  rate, and specialty breakdown.
                </p>
              </div>
              <div className="relative inline-flex self-start rounded-[6px] border border-border bg-card p-0.5 text-xs shadow-card">
                {(
                  [
                    { id: "activity", label: "Sleep Duration" },
                    { id: "heart", label: "Heart Rate Range" },
                  ] as const
                ).map((tab) => {
                  const active = chartMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setChartMode(tab.id)}
                      className={cn(
                        "relative z-10 cursor-pointer rounded-[4px] px-3 py-1 font-semibold transition-colors",
                        active ? "text-white" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="landing-chart-tab"
                          transition={{ type: "spring", stiffness: 420, damping: 30 }}
                          className="absolute inset-0 -z-10 rounded-[4px] bg-primary"
                        />
                      )}
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-12">
              <Card className="min-w-0 overflow-hidden transition-all duration-250 hover:border-primary/30 hover:shadow-dropdown lg:col-span-8">
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <div>
                    <CardTitle>
                      {chartMode === "activity"
                        ? "Daily Sleep Recordings (Minutes)"
                        : "Peak, Mean & Resting Heart Rate (BPM)"}
                    </CardTitle>
                    <CardDescription>
                      {chartMode === "activity"
                        ? "Bundled Fitbit telemetry — missing days remain empty gaps"
                        : "Resting estimate averages the three lowest hourly readings"}
                    </CardDescription>
                  </div>
                  <Badge variant="outline">Sample Dataset</Badge>
                </CardHeader>
                <CardContent className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    {chartMode === "activity" ? (
                      <BarChart data={VITALS_PREVIEW} barSize={28}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                        <XAxis dataKey="date" tick={axisTick} axisLine={false} tickLine={false} />
                        <YAxis tick={axisTick} axisLine={false} tickLine={false} />
                        <RechartsTooltip {...tooltipProps} />
                        <Bar dataKey="sleepMin" name="Sleep (min)" fill="#2E37A4" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    ) : (
                      <LineChart data={VITALS_PREVIEW}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                        <XAxis dataKey="date" tick={axisTick} axisLine={false} tickLine={false} />
                        <YAxis tick={axisTick} domain={[45, 110]} axisLine={false} tickLine={false} />
                        <RechartsTooltip {...tooltipProps} />
                        <Line type="monotone" dataKey="maxBpm" name="Max BPM" stroke="#F36C3D" strokeWidth={2} dot={{ r: 3 }} />
                        <Line type="monotone" dataKey="meanBpm" name="Mean BPM" stroke="#2E37A4" strokeWidth={2} dot={{ r: 3 }} />
                        <Line type="monotone" dataKey="restingBpm" name="Resting Est." stroke="#00D3C7" strokeWidth={2} dot={{ r: 3 }} />
                      </LineChart>
                    )}
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              <Card className="min-w-0 overflow-hidden transition-all duration-250 hover:border-primary/30 hover:shadow-dropdown lg:col-span-4">
                <CardHeader className="flex flex-row items-center justify-between">
                  <CardTitle>Top Departments</CardTitle>
                  <Badge variant="outline">Weekly</Badge>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="relative h-52 w-full">
                    <div className="pointer-events-none absolute inset-0 z-0 flex flex-col items-center justify-center">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Total Patients
                      </span>
                      <span className="text-xl font-bold text-foreground tabular-nums">
                        {stats.totalDept}
                      </span>
                    </div>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <RechartsTooltip
                          {...tooltipProps}
                          wrapperStyle={{ zIndex: 50, pointerEvents: "none" }}
                        />
                        <Pie
                          data={DEPARTMENT_DONUT}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={56}
                          outerRadius={82}
                          paddingAngle={2}
                        >
                          {DEPARTMENT_DONUT.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {DEPARTMENT_DONUT.map((item) => (
                      <div
                        key={item.name}
                        className="flex items-center justify-between gap-1.5 rounded-[5px] border border-border/70 bg-muted/50 px-2.5 py-1.5 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/30 hover:bg-card"
                      >
                        <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="truncate">{item.name}</span>
                        </span>
                        <strong className="shrink-0 font-semibold text-foreground tabular-nums">
                          {item.value}
                        </strong>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>
          </section>
        </ScrollReveal>

        {/* How It Works — Staggered Scroll Reveal + Cursor Spotlight Cards */}
        <section id="workflow" className="space-y-4 scroll-mt-20">
          <ScrollReveal>
            <h2 className="text-xl font-bold tracking-tight text-foreground">How It Works</h2>
            <p className="text-xs text-muted-foreground">
              End-to-end encrypted records backed by Base Sepolia verification.
            </p>
          </ScrollReveal>
          <ScrollStagger className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW_STEPS.map(({ step, icon: Icon, tone, spotlight, title, detail }) => (
              <ScrollStaggerItem key={step} className="h-full">
                <SpotlightCard spotlightColor={spotlight} className="h-full">
                  <CardContent className="p-5">
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          "flex h-10 w-10 items-center justify-center rounded-full shadow-xs transition-transform duration-250 group-hover:scale-110 group-hover:rotate-3",
                          tone,
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <Badge variant="outline" className="font-mono">
                        Step {step}
                      </Badge>
                    </div>
                    <h3 className="mt-4 text-[15px] font-bold text-foreground">{title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{detail}</p>
                  </CardContent>
                </SpotlightCard>
              </ScrollStaggerItem>
            ))}
          </ScrollStagger>
        </section>

        {/* Role Portals — Staggered Scroll Reveal + Spotlight Hover Cards */}
        <section id="roles" className="space-y-4 scroll-mt-20">
          <ScrollReveal>
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              Dedicated Role Portals
            </h2>
            <p className="text-xs text-muted-foreground">
              Patients, doctors, and administrators each work in an isolated role workspace.
            </p>
          </ScrollReveal>
          <ScrollStagger className="grid gap-5 lg:grid-cols-3">
            {ROLE_CARDS.map(
              ({ icon: Icon, iconBg, spotlight, role, badge, badgeVariant, summary, points }) => (
                <ScrollStaggerItem key={role} className="h-full">
                  <SpotlightCard spotlightColor={spotlight} className="h-full">
                    <CardHeader className="flex flex-row items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={cn(
                            "flex h-9 w-9 items-center justify-center rounded-full shadow-xs transition-transform duration-250 group-hover:scale-110",
                            iconBg,
                          )}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <CardTitle>{role}</CardTitle>
                      </div>
                      <Badge variant={badgeVariant}>{badge}</Badge>
                    </CardHeader>
                    <CardContent className="flex flex-1 flex-col justify-between space-y-4">
                      <div className="space-y-3">
                        <p className="text-xs leading-relaxed text-muted-foreground">{summary}</p>
                        <ul className="space-y-2 text-xs text-foreground">
                          {points.map((pt) => (
                            <li key={pt} className="flex items-start gap-2">
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                              <span>{pt}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <Link href="/test" className="group/btn block pt-2">
                        <Button variant="outline" className="w-full justify-between">
                          <span>Launch {role} Demo</span>
                          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover/btn:translate-x-1" />
                        </Button>
                      </Link>
                    </CardContent>
                  </SpotlightCard>
                </ScrollStaggerItem>
              ),
            )}
          </ScrollStagger>
        </section>

        {/* Base Sepolia Contracts + CTA */}
        <ScrollReveal>
          <section id="contracts" className="grid gap-5 lg:grid-cols-12 scroll-mt-20">
            <SpotlightCard className="lg:col-span-7">
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-primary" />
                  <CardTitle>Verified Base Sepolia Contracts</CardTitle>
                </div>
                <CardDescription>
                  Registry and consultation escrow smart contracts powering this clinic portal
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex flex-col gap-2 rounded-[6px] border border-border bg-muted/60 p-3 transition-colors hover:border-primary/30 hover:bg-muted sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold text-foreground">EHRRegistry</p>
                    <p className="font-mono text-2xs text-muted-foreground">
                      Start block{" "}
                      {contractDeployments.deploymentBlocks.EHRRegistry.toLocaleString("en-US")}
                    </p>
                  </div>
                  <AddressChip address={contractDeployments.EHRRegistry} explorer />
                </div>
                <div className="flex flex-col gap-2 rounded-[6px] border border-border bg-muted/60 p-3 transition-colors hover:border-primary/30 hover:bg-muted sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold text-foreground">ConsultationEscrow</p>
                    <p className="font-mono text-2xs text-muted-foreground">
                      Start block{" "}
                      {contractDeployments.deploymentBlocks.ConsultationEscrow.toLocaleString("en-US")}
                    </p>
                  </div>
                  <AddressChip address={contractDeployments.ConsultationEscrow} explorer />
                </div>
              </CardContent>
            </SpotlightCard>

            <div className="clinical-banner relative flex flex-col justify-between overflow-hidden rounded-[6px] p-6 text-white shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:shadow-dropdown lg:col-span-5">
              <div className="clinical-grid-pattern pointer-events-none absolute inset-0 opacity-20" />
              <div className="relative z-10">
                <span className="inline-flex rounded bg-white/15 px-2 py-0.5 text-[11px] font-semibold">
                  Ready to Start
                </span>
                <h3 className="mt-2.5 text-xl font-bold leading-snug">
                  Connect your wallet or explore with demo accounts
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-white/85">
                  Test Patient record sharing, Doctor SOAP charting and patient analytics, and Admin
                  dispute governance immediately.
                </p>
              </div>
              <div className="relative z-10 mt-5 flex flex-wrap gap-2">
                <Magnetic strength={4}>
                  <Link href={authenticated ? portalHref : "/login"} className="group">
                    <Button className="bg-white text-[#2E37A4] hover:bg-white/95">
                      {authenticated ? "Open Portal" : "Sign In"}
                      <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </Button>
                  </Link>
                </Magnetic>
                <Magnetic strength={4}>
                  <Link href="/test">
                    <Button
                      variant="outline"
                      className="border-white/30 bg-white/10 text-white hover:bg-white/20 hover:text-white"
                    >
                      Offline Demo
                    </Button>
                  </Link>
                </Magnetic>
              </div>
            </div>
          </section>
        </ScrollReveal>
      </main>

      <footer className="relative z-10 border-t border-border bg-card py-4">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-center gap-1 px-4 text-center text-xs text-muted-foreground sm:px-6">
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            <span>&copy; 2026 {siteConfig.name}</span>
            <span aria-hidden="true">·</span>
            <span>
              Designed &amp; developed by{" "}
              <a
                href={siteConfig.author.url}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
              >
                {siteConfig.author.name}
              </a>
            </span>
            <span aria-hidden="true">·</span>
            <Link
              href="/status"
              className="inline-flex items-center gap-1.5 font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-primary hover:underline"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
              System Status
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
