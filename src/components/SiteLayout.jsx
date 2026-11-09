import { Outlet } from "react-router-dom";
import ScrollToTop from "./ScrollToTop";
import SiteHeader from "./SiteHeader";
import SiteFooter from "./SiteFooter";
import WhatsAppFloat from "./WhatsAppFloat";

export default function SiteLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground font-inter">
      <ScrollToTop />
      <SiteHeader />
      <main className="site-main-content flex-1 pt-[65px] sm:pt-[89px]">
        <Outlet />
      </main>
      <SiteFooter />
      <WhatsAppFloat />
    </div>
  );
}