import { ThemeProvider } from "next-themes";
import { useAuth } from "@/lib/AuthContext";

export const SITE_THEME_STORAGE_KEY = "next-site-theme";
export const OS_LOGIN_THEME_STORAGE_KEY = "next-os-login-theme";

export function getOSThemeStorageKey(user) {
  const identity = String(user?.id || user?.email || "authenticated").trim() || "authenticated";
  return `next-os-theme:${encodeURIComponent(identity)}`;
}

function ScopedThemeProvider({ children, storageKey }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="dark"
      enableSystem={false}
      disableTransitionOnChange
      storageKey={storageKey}
    >
      {children}
    </ThemeProvider>
  );
}

export function SiteThemeProvider({ children }) {
  return <ScopedThemeProvider storageKey={SITE_THEME_STORAGE_KEY}>{children}</ScopedThemeProvider>;
}

export function OSLoginThemeProvider({ children }) {
  return <ScopedThemeProvider storageKey={OS_LOGIN_THEME_STORAGE_KEY}>{children}</ScopedThemeProvider>;
}

export function OSUserThemeProvider({ children }) {
  const { user } = useAuth();
  const storageKey = getOSThemeStorageKey(user);
  return (
    <ScopedThemeProvider key={storageKey} storageKey={storageKey}>
      {children}
    </ScopedThemeProvider>
  );
}

export default SiteThemeProvider;
