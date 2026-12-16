import { LogoMark } from "@/components/ui/logo";
import { cn } from "@/lib/utils";
import Link from "next/link";

export function AuthBrand({ className }: { className?: string }) {
  return (
    <Link href="/" aria-label="EHR home" className={cn("inline-flex", className)}>
      <LogoMark />
    </Link>
  );
}
