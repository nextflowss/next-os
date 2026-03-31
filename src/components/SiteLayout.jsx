import { Outlet } from "react-router-dom";
import ScrollToTop from "./ScrollToTop";
import SiteHeader from "./SiteHeader";
import SiteFooter from "./SiteFooter";
import WhatsAppFloat from "./WhatsAppFloat";

export default function SiteLayout() {
  return (
    <div className="min-h-screen bg-background text-foreground font-inter">
      <ScrollToTop />
      <SiteHeader />
      <main className="pt-[72px]">
        <Outlet />
      </main>
      <SiteFooter />
      <WhatsAppFloat />
    </div>
  );
}