import { expect, test } from "@playwright/test";

test("keeps local-vault navigation usable by keyboard when landing models fail", async ({ page }) => {
  // Wider than the poster viewport, so the 3D phone loads, but still narrow enough for the light showcase image.
  await page.setViewportSize({ width: 700, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  let failedModelRequests = 0;
  const requestedModels: string[] = [];
  await page.route("**/models/landing/v2/**", (route) => {
    const { pathname } = new URL(route.request().url());
    requestedModels.push(pathname);
    if (!pathname.endsWith(".glb")) return route.continue();
    failedModelRequests += 1;
    return route.abort();
  });

  await page.goto("/landing");
  const scene = page.locator("[data-landing-desktop-scene]:visible");
  await expect(scene).toHaveAttribute("data-input-ready", "true");
  await page.keyboard.press("PageDown");
  await expect(scene).toHaveAttribute("data-scene-step", "unlocked", { timeout: 20_000 });
  await expect(page.locator("[data-landing-primary-phone] [data-landing-phone-fallback-frame]")).toBeVisible();
  expect(failedModelRequests).toBeGreaterThan(0);

  await page.keyboard.press("PageDown");
  await expect(scene).toHaveAttribute("data-scene-step", "devices", { timeout: 20_000 });
  // The phone model is the only one a small screen needs: the showcase there is a light image.
  expect(requestedModels.some((pathname) => pathname.includes("macbook"))).toBe(false);
  const localVaultLink = scene.locator('a[href="/local?from=landing"]');
  await expect(localVaultLink).toBeVisible();
  await localVaultLink.focus();
  await expect(localVaultLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/local\?from=landing$/);
});

for (const phase of ["at page load", "during a transition"] as const) {
  test(`opens Local Vault from the header start menu by keyboard ${phase}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // Reduced motion shortens the unlock demo too much to act while it is still running.
    await page.emulateMedia({ reducedMotion: phase === "at page load" ? "reduce" : "no-preference" });

    await page.goto("/landing");
    const scene = page.locator("[data-landing-desktop-scene]:visible");
    await expect(scene).toHaveAttribute("data-input-ready", "true", { timeout: 20_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Authenticator, sesuai pilihan Anda." })).toHaveCount(1);
    if (phase === "during a transition") {
      await page.keyboard.press("PageDown");
      await expect(scene).toHaveAttribute("aria-busy", "true");
    }

    const startMenu = page.locator("[data-landing-header]").getByRole("button", { name: "Mulai" });
    await startMenu.focus();
    await expect(startMenu).toBeFocused();
    await page.keyboard.press("ArrowDown");
    const localVaultItem = page.getByRole("menuitem", { name: "Coba Local Vault" });
    await expect(localVaultItem).toBeFocused();
    if (phase === "during a transition") expect(await scene.getAttribute("aria-busy")).toBe("true");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/local\?from=landing$/);
  });
}
