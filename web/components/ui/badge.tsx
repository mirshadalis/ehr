import { cn } from "@/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";

/* Preclinic exact Light & Dark outlined / soft-velvet clinical status badges */
const badgeVariants = cva(
  "inline-flex items-center rounded-[5px] px-2 py-0.5 text-xs font-semibold transition-colors",
  {
    variants: {
      variant: {
        default:
          "border border-primary/30 bg-[#ECEDF7] text-[#2E37A4] dark:border-[#3538CD]/70 dark:bg-[#031633] dark:text-[#98A2FF]",
        secondary:
          "border border-border bg-muted text-foreground dark:border-[#202A36] dark:bg-[#090C2A] dark:text-[#D9DCFF]",
        success:
          "border border-[#27AE60]/45 bg-[#F4FBF7] text-[#27AE60] dark:border-[#27AE60]/70 dark:bg-[#051B11] dark:text-[#27AE60]",
        destructive:
          "border border-[#EF1E1E]/45 bg-[#FEF4F4] text-[#EF1E1E] dark:border-[#EF1E1E]/70 dark:bg-[#330A0A] dark:text-[#EF1E1E]",
        danger:
          "border border-[#EF1E1E]/45 bg-[#FEF4F4] text-[#EF1E1E] dark:border-[#EF1E1E]/70 dark:bg-[#330A0A] dark:text-[#EF1E1E]",
        warning:
          "border border-[#E2B93B]/55 bg-[#FEFBF5] text-[#B88B14] dark:border-[#E2B93B]/70 dark:bg-[#332701] dark:text-[#E2B93B]",
        info:
          "border border-[#2F80ED]/45 bg-[#F4F9FE] text-[#2F80ED] dark:border-[#2F80ED]/70 dark:bg-[#032830] dark:text-[#5EA4FF]",
        cyan:
          "border border-[#00D3C7]/50 bg-[#E8FBFA] text-[#0E9384] dark:border-[#00D3C7]/70 dark:bg-[#103138] dark:text-[#00D3C7]",
        solidSuccess: "bg-[#27AE60] text-white",
        solidDanger: "bg-[#EF1E1E] text-white",
        outline:
          "border border-border bg-card text-foreground dark:border-[#202A36] dark:bg-[#03041A] dark:text-[#BCC7E1]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { badgeVariants };
