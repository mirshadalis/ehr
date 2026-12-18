"use client";

import { MotionConfig } from "framer-motion";
import { store } from "@/store";
import { ThemeProvider } from "next-themes";
import { Provider as ReduxProvider } from "react-redux";
import { Toaster } from "sonner";
import { ConfirmDialogProvider } from "@/components/ui/confirm-dialog";
import { SuccessFeedbackProvider } from "@/components/ui/success-feedback";
import { TooltipProvider } from "@/components/ui/tooltip";
import { EhrProvider } from "./ehr-provider";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ReduxProvider store={store}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
        <MotionConfig reducedMotion="user">
          <TooltipProvider>
            <ConfirmDialogProvider>
              <SuccessFeedbackProvider>
                <EhrProvider>
                  {children}
                  <Toaster
                    position="top-right"
                    richColors
                    closeButton
                    toastOptions={{
                      className: "rounded-xl border border-border shadow-dropdown",
                    }}
                  />
                </EhrProvider>
              </SuccessFeedbackProvider>
            </ConfirmDialogProvider>
          </TooltipProvider>
        </MotionConfig>
      </ThemeProvider>
    </ReduxProvider>
  );
}
