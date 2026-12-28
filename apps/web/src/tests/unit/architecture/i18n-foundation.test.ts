/** @vitest-environment jsdom */

import { act, createElement, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createTranslator, NextIntlClientProvider, type IntlError } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../messages/en.json";
import idMessages from "../../../../messages/id.json";
import {
  defaultLocale,
  deterministicTimeZone,
  formattingLocales,
  isAppLocale,
  localeCookieName,
  resolveCookieLocale,
  resolveLocale,
} from "@/i18n/config";
import { formatJakartaAuditDateTime, formatLocalDateTime, formatRelativeDateTime } from "@/i18n/format";
import { LocaleSwitcher } from "@/i18n/locale-switcher";

vi.unmock("next-intl");
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const refresh = vi.fn();
const TestIntlProvider = NextIntlClientProvider as ComponentType<{
  locale: "id" | "en";
  messages: typeof idMessages;
  children?: ReactNode;
}>;
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

class TestMessagePort {
  public peer: TestMessagePort | null = null;
  public onmessage: ((event: MessageEvent) => void) | null = null;

  public start(): void {}
  public close(): void {}
  public postMessage(data: unknown): void {
    this.peer?.onmessage?.(new MessageEvent("message", { data }));
  }
}

class FakeMessageChannel {
  public readonly port1 = new TestMessagePort();
  public readonly port2 = new TestMessagePort();

  public constructor() {
    this.port1.peer = this.port2;
    this.port2.peer = this.port1;
  }
}

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  vi.unstubAllGlobals();
  root = undefined;
  refresh.mockClear();
  document.cookie = `${localeCookieName}=; Path=/; Max-Age=0`;
  document.documentElement.lang = "id";
  window.history.replaceState(null, "", "/");
  document.body.innerHTML = "";
  Reflect.deleteProperty(navigator, "serviceWorker");
});

describe("i18n foundation", () => {
  it("accepts only supported locales and falls back deterministically to Indonesian", () => {
    expect(defaultLocale).toBe("id");
    expect(isAppLocale("id")).toBe(true);
    expect(isAppLocale("en")).toBe(true);
    expect(isAppLocale("en-US")).toBe(false);
    expect(resolveLocale(undefined)).toBe("id");
    expect(resolveLocale("malformed")).toBe("id");
    expect(resolveLocale("en")).toBe("en");
    expect(resolveLocale("EN")).toBe("id");
  });

  it("reads the locale cookie without regard to letter case, as Vercel matches the /landing rewrite", () => {
    expect(["en", "EN", "En", "eN"].map(resolveCookieLocale)).toEqual(["en", "en", "en", "en"]);
    expect(["id", "ID", "en-US", "", undefined].map(resolveCookieLocale)).toEqual(["id", "id", "id", "id", "id"]);
  });

  it("keeps English and Indonesian catalogs at exact, non-empty key parity with valid ICU messages", () => {
    expect(catalogEntries(enMessages).map(({ key }) => key)).toEqual(catalogEntries(idMessages).map(({ key }) => key));
    expect(
      [...catalogEntries(idMessages), ...catalogEntries(enMessages)].every((entry) => entry.value.trim().length > 0),
    ).toBe(true);
    expect(validateCatalog("id", idMessages)).toEqual([]);
    expect(validateCatalog("en", enMessages)).toEqual([]);
    expect(idMessages).not.toHaveProperty("Access");
    expect(Object.keys(idMessages)).toEqual(
      expect.arrayContaining([
        "Identity",
        "Crypto",
        "AuthenticatorAccount",
        "OtpRuntime",
        "VaultManagement",
        "VaultMembership",
        "Sync",
        "VaultArchive",
        "AccountDeletion",
      ]),
    );
  });

  it("formats fixed dates and plurals according to each locale", () => {
    const date = new Date("2026-07-26T13:28:00.000Z");
    const options: Intl.DateTimeFormatOptions = {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    };
    const indonesianDate = new Intl.DateTimeFormat(formattingLocales.id, options).format(date);
    const englishDate = new Intl.DateTimeFormat(formattingLocales.en, options).format(date);
    expect(indonesianDate).not.toBe(englishDate);
    expect(indonesianDate).toContain("26 Jul 2026");
    expect(englishDate).toContain("Jul 26, 2026");
    expect(deterministicTimeZone).toBe("UTC");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(formatLocalDateTime(date, "id")).not.toBe(formatLocalDateTime(date, "en"));
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
    expect(formatJakartaAuditDateTime(date.toISOString(), "id")).toContain("26 Jul 2026");
    expect(formatJakartaAuditDateTime(date.toISOString(), "en")).toContain("Jul 26, 2026");
    expect(formatRelativeDateTime("2026-07-24T13:28:00.000Z", "id", date.getTime())).toBe("2 hari yang lalu");
    expect(formatRelativeDateTime("2026-07-24T13:28:00.000Z", "en", date.getTime())).toBe("2 days ago");

    const id = createTranslator({ locale: "id", messages: idMessages });
    const en = createTranslator({ locale: "en", messages: enMessages });
    expect(id("OtpRuntime.local.remaining", { seconds: 2 })).toBe("2 detik tersisa");
    expect(en("OtpRuntime.local.remaining", { seconds: 1 })).toBe("1 second remaining");
  });

  it("renders a representative client surface from the English catalog", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        createElement(TestIntlProvider, { locale: "en", messages: enMessages }, createElement(LocaleSwitcher)),
      ),
    );

    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Choose language"]');
    expect(trigger?.textContent).toContain("English");
    expect(trigger?.title).toBe("Current language: English");
    await act(async () => trigger?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
    const options = [...document.body.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    expect(options.map((option) => option.textContent)).toEqual(["Bahasa Indonesia", "English"]);
    expect(options[1]?.getAttribute("aria-checked")).toBe("true");
  });

  it("keeps the current locale when the active worker cannot refresh the offline shell", async () => {
    vi.stubGlobal("MessageChannel", FakeMessageChannel);
    const worker = {
      postMessage: vi.fn((_message: unknown, ports: Transferable[]) => {
        const port = ports[0];
        const reply = port && Reflect.get(port, "postMessage");
        if (typeof reply === "function") reply.call(port, { type: "RHSIA_OFFLINE_SHELL_REFRESH_FAILED" });
      }),
    };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => ({ waiting: null, update: vi.fn() }), controller: worker },
    });
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        createElement(TestIntlProvider, { locale: "id", messages: idMessages }, createElement(LocaleSwitcher)),
      ),
    );
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Pilih bahasa"]');
    await act(async () => trigger?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
    const englishOption = [...document.body.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(
      (option) => option.textContent === "English",
    );
    await act(async () => englishOption?.click());
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Ganti bahasa",
    );
    await act(async () => confirm?.click());
    await act(async () =>
      vi.waitFor(() => expect(document.body.textContent).toContain("Bahasa saat ini dipertahankan")),
    );

    expect(worker.postMessage).toHaveBeenCalledTimes(2);
    expect(document.cookie).toContain(`${localeCookieName}=id`);
    expect(document.documentElement.lang).toBe("id");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("discovers a compatible waiting worker before messaging an older active worker", async () => {
    vi.stubGlobal("MessageChannel", FakeMessageChannel);
    const waitingWorker = {
      postMessage: vi.fn((_message: unknown, ports: Transferable[]) => {
        const port = ports[0];
        const reply = port && Reflect.get(port, "postMessage");
        if (typeof reply === "function") reply.call(port, { type: "RHSIA_OFFLINE_SHELL_REFRESHED" });
      }),
    };
    const oldActiveWorker = { postMessage: vi.fn() };
    const update = vi.fn(async () => {});
    const registration = { waiting: null as typeof waitingWorker | null, update };
    update.mockImplementation(async () => {
      registration.waiting = waitingWorker;
    });
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => registration, controller: oldActiveWorker },
    });
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        createElement(TestIntlProvider, { locale: "id", messages: idMessages }, createElement(LocaleSwitcher)),
      ),
    );
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Pilih bahasa"]');
    await act(async () => trigger?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
    const englishOption = [...document.body.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(
      (option) => option.textContent === "English",
    );
    await act(async () => englishOption?.click());
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Ganti bahasa",
    );
    await act(async () => confirm?.click());

    await act(async () => vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce()));
    expect(registration.update).toHaveBeenCalledOnce();
    expect(waitingWorker.postMessage).toHaveBeenCalledOnce();
    expect(oldActiveWorker.postMessage).not.toHaveBeenCalled();
  });

  it("lets the waiting worker refresh every owned shell cache without waiting for an older active worker", async () => {
    vi.stubGlobal("MessageChannel", FakeMessageChannel);
    const waitingWorker = {
      postMessage: vi.fn((_message: unknown, ports: Transferable[]) => {
        const port = ports[0];
        const reply = port && Reflect.get(port, "postMessage");
        if (typeof reply === "function") reply.call(port, { type: "RHSIA_OFFLINE_SHELL_REFRESHED" });
      }),
    };
    const oldActiveWorker = { postMessage: vi.fn() };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => ({ waiting: waitingWorker }), controller: oldActiveWorker },
    });
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        createElement(TestIntlProvider, { locale: "id", messages: idMessages }, createElement(LocaleSwitcher)),
      ),
    );
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Pilih bahasa"]');
    await act(async () => trigger?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
    const englishOption = [...document.body.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(
      (option) => option.textContent === "English",
    );
    await act(async () => englishOption?.click());
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Ganti bahasa",
    );
    await act(async () => confirm?.click());

    await act(async () => vi.waitFor(() => expect(refresh).toHaveBeenCalledOnce()));
    expect(waitingWorker.postMessage).toHaveBeenCalledOnce();
    expect(oldActiveWorker.postMessage).not.toHaveBeenCalled();
    expect(document.cookie).toContain(`${localeCookieName}=en`);
  });

  it("writes the locale cookie, updates document language, and refreshes without changing routes", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(
        createElement(TestIntlProvider, { locale: "id", messages: idMessages }, createElement(LocaleSwitcher)),
      ),
    );

    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Pilih bahasa"]');
    expect(trigger?.textContent).toContain("Bahasa Indonesia");
    window.history.replaceState(null, "", "/vaults/invitations/redeem#secure-share-secret");
    await act(async () => trigger?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })));
    const englishOption = [...document.body.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find(
      (option) => option.textContent === "English",
    );
    await act(async () => englishOption?.click());
    expect(document.body.textContent).toContain("Ganti bahasa aplikasi?");
    const confirm = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === "Ganti bahasa",
    );
    await act(async () => confirm?.click());

    expect(window.location.pathname).toBe("/vaults/invitations/redeem");
    expect(window.location.hash).toBe("#secure-share-secret");
    expect(document.cookie).toContain(`${localeCookieName}=en`);
    expect(document.documentElement.lang).toBe("en");
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    expect(refresh).toHaveBeenCalledOnce();
  });
});

function validateCatalog(locale: "id" | "en", messages: typeof idMessages): string[] {
  const errors: string[] = [];
  const translator = createTranslator({
    locale,
    messages,
    onError: (error: IntlError) => errors.push(`${error.code}: ${error.message}`),
  });
  const values = {
    account: "account",
    count: 2,
    current: 2,
    next: 3,
    recoverable: 2,
    accounts: 2,
    members: 2,
    invitations: 2,
    date: "date",
    email: "user@example.test",
    link: "https://example.test/invitation#secret",
    id: "opaque-id",
    issuer: "issuer",
    label: "label",
    language: "language",
    phrase: "HAPUS AKUN",
    receiptId: "receipt-id",
    reference: "request-reference",
    version: "0.1.0",
    name: "name",
    newVault: "no",
    number: 2,
    position: 2,
    role: "role",
    seconds: 2,
    state: "state",
    vault: "vault",
    source: "source",
    topic: "topic",
    value: "value",
    tag: "tag",
    token: (chunks: ReactNode) => chunks,
  };
  for (const { key } of catalogEntries(messages)) translator.rich(key as never, values as never);
  return errors;
}

function catalogEntries(value: unknown, prefix = ""): Array<{ key: string; value: string }> {
  if (typeof value === "string") return [{ key: prefix, value }];
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`Invalid catalog node at ${prefix || "root"}.`);
  return Object.entries(value).flatMap(([key, child]) => catalogEntries(child, prefix ? `${prefix}.${key}` : key));
}
