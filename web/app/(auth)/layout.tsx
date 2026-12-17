import Link from "next/link";
import { SmoothScrollProvider } from "@/components/ui/interactive";
import { siteConfig } from "@/config/site";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <SmoothScrollProvider>
      <div className="clinical-hero-bg flex min-h-screen flex-col">
        <div className="flex flex-1 items-center justify-center p-4 sm:p-6">{children}</div>
        <footer className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 pb-5 text-center text-2xs text-muted-foreground">
          <span>
            &copy; 2026 {siteConfig.name} · Designed &amp; developed by{" "}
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
            className="inline-flex items-center gap-1 font-medium underline-offset-4 transition-colors hover:text-primary hover:underline"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
            System Status
          </Link>
        </footer>
      </div>
    </SmoothScrollProvider>
  );
}
