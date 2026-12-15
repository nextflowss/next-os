/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import NativePushControl from "./NativePushControl";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/services/base44/function-gateway", () => ({ invokeNextOSBackendFunction: invoke }));
const endpoint = "https://fcm.googleapis.com/fcm/send/fixture";
let priorWorker;
beforeEach(() => {
  invoke.mockReset();
  priorWorker = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: {
    getRegistration: vi.fn().mockResolvedValue({
      scope: new URL("/os/", location.origin).href,
      pushManager: { getSubscription: vi.fn().mockResolvedValue({ endpoint }) },
    }),
    register: vi.fn(),
  } });
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("Notification", { requestPermission: vi.fn() });
  vi.stubGlobal("PushManager", function PushManager() {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (priorWorker) Object.defineProperty(navigator, "serviceWorker", priorWorker);
  else Reflect.deleteProperty(navigator, "serviceWorker");
});

test("gate closed: device opt-out remains available without registration or permission prompts", async () => {
  invoke.mockResolvedValueOnce({ configured: false, publicKey: "", canUnsubscribe: true })
    .mockResolvedValueOnce({ ok: true, updated: 1 });
  render(<NativePushControl empresaId="tenant-a" />);
  const disable = await screen.findByRole("button", { name: "Desativar" });
  expect(screen.queryByRole("button", { name: "Ativar", exact: true })).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
  fireEvent.click(disable);
  expect(await screen.findByText("Notificações desativadas nesta empresa.")).toBeTruthy();
  expect(invoke).toHaveBeenNthCalledWith(2, "manageWebPush", {
    operation: "unsubscribe", empresaId: "tenant-a", endpoint,
  });
  expect(navigator.serviceWorker.register).not.toHaveBeenCalled();
  expect(Notification.requestPermission).not.toHaveBeenCalled();
});

test("registry not installed: do not show a nonfunctional opt-out control", async () => {
  invoke.mockResolvedValue({ configured: false, publicKey: "" });
  render(<NativePushControl empresaId="tenant-a" />);
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("button")).toBeNull();
});
