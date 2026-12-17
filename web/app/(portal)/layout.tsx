import { Footer } from "@/components/layout/footer";
import { Header } from "@/components/layout/header";
import { PortalScrollArea } from "@/components/layout/portal-scroll-area";
import { Sidebar } from "@/components/layout/sidebar";
import { PortalGuard } from "@/components/ehr/portal-guard";

export default function PortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalGuard>
      <div className="flex h-screen overflow-hidden bg-background">
        <Sidebar />
        <div className="flex flex-1 flex-col overflow-hidden">
          <Header />
          <PortalScrollArea>
            {children}
            <Footer />
          </PortalScrollArea>
        </div>
      </div>
    </PortalGuard>
  );
}
