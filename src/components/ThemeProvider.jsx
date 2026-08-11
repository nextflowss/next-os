import { ThemeProvider } from "next-themes";

export const SITE_THEME_STORAGE_KEY = "next-site-theme";
export const OS_LOGIN_THEME_STORAGE_KEY = "next-os-login-theme";

export function getOSThemeStorageKey(user) {
  const identity = String(user?.id || user?.email || "