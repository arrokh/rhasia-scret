import { expect, test } from "@playwright/test";

// ADR-0067: only a production build serves `/landing` as a prerendered file with its hash-based CSP.
test.describe("static landing page", () => {
  for (const { cookie, lang, title } of [
    { cookie: undefined, lang: "id", title: "Authenticator, sesuai pilihan Anda." },
    { cookie: "en", lang: "en", title: "Your authenticator, your choice." },
  ]) {
    test(`serves the ${lang} variant with one hash-only CSP and no violations`, async ({ page, context, baseURL }) => {
      if (cookie) await context.addCookies([{ name: "RHSIA_LOCALE", value: cookie, url: baseURL }]);
      const violations: string[] = [];
      await page.exposeFunction("reportCspViolation", (directive: string) => violations.push(directive));
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          (window as unknown as { reportCspViolation: (directive: string) => void }).reportCspViolation(
            event.violatedDirective,
          );
        });
      });

      // Wait for lazy chunks and the motion scene too, so late violations are counted.
      const response = await page.goto("/landing", { waitUntil: "networkidle" });
      const policies = (await response?.headersArray())
        ?.filter((header) => header.name.toLowerCase() === "content-security-policy")
        .map((header) => header.value);
      const scriptDirectives = (policies?.[0] ?? "")
        .split(";")
        .map((directive) => directive.trim())
        .filter((directive) => /^script-src(?:-elem)? /.test(directive));

      expect(response?.status()).toBe(200);
      expect(policies).toHaveLength(1);
      expect(scriptDirectives).toHaveLength(2);
      for (const directive of scriptDirectives) {
        expect(directive).toContain("'sha256-");
        expect(directive).not.toMatch(/'unsafe-inline'|'unsafe-eval'|'nonce-/);
      }
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      // The page title is a visually hidden heading; the phone preview renders its own page headings.
      await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toHaveCount(1);
      expect(violations).toEqual([]);
    });
  }

  test("answers internal variant paths and unknown URLs with the request-rendered 404 page", async ({ request }) => {
    for (const path of ["/en/landing", "/id/landing", "/does-not-exist"]) {
      const response = await request.get(path);
      const body = await response.text();

      expect(response.status(), path).toBe(404);
      expect(response.headers()["content-security-policy"], path).toMatch(/'nonce-[^']+' 'strict-dynamic'/);
      expect(body, path).toMatch(/<script[^>]+nonce="/);
      expect(body, path).toContain('<html lang="id"');
    }
  });
});
