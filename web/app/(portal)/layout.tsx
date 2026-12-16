import { Footer } from "@/components/layout/footer";
import { Header } from "@/components/layout/header";
import { Sidebar } from "@/components/layout/sidebar";
import { PortalGuard } from "@/components/ehr/portal-guard";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalGuard>
      <div className="flex h-screen overflow-hidden bg-background">
        <Sidebar />
        <div className="flex flex-1 flex-col overflow-hidden">
          <Header />
          <main className="workspace-atmosphere flex-1 overflow-y-auto p-4 lg:p-7">
            {children}
            <Footer />
          </main>
        </div>
      </div>
    </PortalGuard>
  );
}
