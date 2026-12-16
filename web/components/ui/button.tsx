import { cn } from "@/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";

const buttonVariants = cva(
  "relative inline-flex items-center justify-center gap-1.5 overflow-hidden rounded-[5px] font-semibold transition-all duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-1 hover:-translate-y-[1px] active:translate-y-0 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "btn-sheen bg-[#2E37A4] text-white shadow-card hover:bg-[#3C449C] hover:shadow-[0_6px_18px_-4px_rgb(46_55_164/0.45)]",
        destructive:
          "bg-[#EF1E1E] text-white shadow-card hover:bg-[#D93030] hover:shadow-[0_6px_16px_-4px_rgb(239_30_30/0.4)]",
        outline:
          "border border-border bg-card text-[#0A1B39] shadow-card hover:border-primary/35 hover:bg-muted dark:border-[#202A36] dark:bg-[#03041A] dark:text-[#E3E3E3] dark:hover:border-[#4C56D0]/50 dark:hover:bg-[#090C2A]",
        secondary:
          "border border-primary/20 bg-accent text-[#2E37A4] hover:border-primary/35 hover:bg-primary/15 dark:border-[#10122C] dark:bg-[#090C2A] dark:text-[#D9DCFF] dark:hover:bg-[#031633]",
        ghost: "text-foreground hover:bg-muted dark:text-[#BCC7E1] dark:hover:bg-[#090C2A]",
        link: "text-primary underline-offset-4 hover:translate-y-0 hover:underline dark:text-[#98A2FF]",
        success:
          "btn-sheen bg-[#27AE60] text-white shadow-card hover:bg-[#219653] hover:shadow-[0_6px_16px_-4px_rgb(39_174_96/0.4)]",
        gradient:
          "btn-sheen preclinic-gradient text-white shadow-card hover:shadow-[0_8px_20px_-4px_rgb(14_147_132/0.45)]",
      },
      size: {
        default: "h-9 px-3.5 text-xs",
        sm: "h-8 px-2.5 text-xs",
        lg: "h-10 px-5 text-sm",
        icon: "h-8 w-8 rounded-full",
        "icon-sm": "h-7 w-7 rounded-full",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  isLoading?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}

export function Button({
  className,
  variant,
  size,
  isLoading,
  children,
  disabled,
  ref,
  ...props
}: ButtonProps) {
  return (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

export { buttonVariants };
