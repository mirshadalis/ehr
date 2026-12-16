import { buttonVariants } from "@/components/ui/button";
import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-6 text-center">
      <p className="font-mono text-7xl font-bold tracking-tight text-primary">404</p>
      <h1 className="mt-4 text-2xl font-bold text-foreground">Page Not Found</h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">
        The requested route does not exist or is no longer available.
      </p>
      <div className="mt-6 flex items-center gap-3">
        <Link href="/dashboard" className={buttonVariants({ size: "lg" })}>
          Go to Dashboard
        </Link>
        <Link href="/login" className={buttonVariants({ size: "lg", variant: "outline" })}>
          Sign In
        </Link>
      </div>
    </div>
  );
}
