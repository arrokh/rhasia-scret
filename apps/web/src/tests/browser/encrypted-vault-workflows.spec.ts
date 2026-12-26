import { resolve } from "node:path";
import { expect, test, type BrowserContext, type Locator, type Page, type Response } from "@playwright/test";
import { cleanBrowserE2eUsers, expireBrowserE2eInvitation } from "./support/e2e-database";
import { e2eUserAlias, e2eUserEmail, type E2E_BROWSER_SCENARIOS, type E2E_BROWSER_ROLES } from "./support/e2e-users";
import { expectVaultLockAction, lockVaultFromSettings } from "./support/vault-account-settings";

const baseUrl = `http://localhost:${process.env.BROWSER_TEST_PORT ?? "3100"}`;
const personalSecret = "e2e personal vault passphrase";
const personalName = "E2E Personal Vault";
const imageTotpSecret = ["JBSW", "Y3DP", "EHPK", "3PXP"].join("");
const accountTag = "Synthetic E2E Work";
const editedAccountName = "image-user-edited-with-a-much-longer-display-name-for-layout";
const manualTotpSecret = ["KRSX", "G5DS", "NFXG", "OIDB"].join("");
const imageTotpUri = `otpauth://totp/E2E%20Image:image-user?secret=${imageTotpSecret}&issuer=E2E%20Image&algorithm=SHA1&digits=6&period=30`;
const manualTotpUri = `otpauth://totp/E2E%20Manual:manual-user?secret=${manualTotpSecret}&issuer=E2E%20Manual&algorithm=SHA256&digits=8&period=45`;

type QueryStateSnapshot = {
  sessionEpoch: number;
  queries: Array<{
    key: readonly unknown[];
    data: unknown;
    status: string;
    dataUpdatedAt: number;
  }>;
  mutations: unknown[];
};

declare global {
  interface Window {
    __RHSIA_E2E_QUERY_STATE__?: () => QueryStateSnapshot;
  }
}

test.beforeEach(async ({ page }) => installMockClipboard(page));

test("clears cached identity query data when another tab changes the authenticated user", async ({
  page,
  context,
  browserName,
}) => {
  const currentAlias = scenarioAlias(browserName, "auth");
  const nextAlias = scenarioAlias(browserName, "personal");
  await cleanBrowserE2eUsers([e2eUserEmail(currentAlias), e2eUserEmail(nextAlias)]);
  await authenticate(context, currentAlias);
  await page.goto("/vaults");
  await initializePersonalVault(page, "E2E Cache Partition Vault", "e2e cache partition passphrase");
  await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => queryStateText(page)).toContain("passkey-recovery-status");

  const nextIdentityTab = await context.newPage();
  await nextIdentityTab.addInitScript(() => {
    type SessionChangeTestWindow = Window & { __localSessionChangeCount?: number };
    const testWindow = window as SessionChangeTestWindow;
    testWindow.__localSessionChangeCount = 0;
    window.addEventListener("rhasia-scret:session-change", () => {
      testWindow.__localSessionChangeCount = (testWindow.__localSessionChangeCount ?? 0) + 1;
    });
  });
  try {
    await authenticate(context, nextAlias);
    await nextIdentityTab.goto("/vaults");
    await expect(nextIdentityTab.getByRole("heading", { name: "Siapkan Brankas Pribadi" })).toBeVisible({
      timeout: 30_000,
    });
    await page.evaluate(() => {
      document.body.dataset.remoteSessionChangeCount = "0";
      window.addEventListener("rhasia-scret:remote-session-change", () => {
        const count = Number(document.body.dataset.remoteSessionChangeCount ?? "0") + 1;
        document.body.dataset.remoteSessionChangeCount = String(count);
      });
    });
    await nextIdentityTab.evaluate(() => {
      window.localStorage.setItem("rhasia-scret:session-change", "synthetic-baseline-barrier");
      window.localStorage.removeItem("rhasia-scret:session-change");
    });
    await expect(page.locator("body")).toHaveAttribute("data-remote-session-change-count", "1");
    await page.evaluate(() => {
      document.body.dataset.remoteSessionChangeCount = "0";
    });
    await expect
      .poll(async () => {
        const query = await passkeyRecoveryStatusQuery(page);
        return query?.status === "success" && query.data !== undefined;
      })
      .toBe(true);
    const stateBeforeAuthCompletion = await queryState(page);
    const statusBeforeAuthCompletion = await passkeyRecoveryStatusQuery(page);
    expect(statusBeforeAuthCompletion?.data).toEqual({ enrolled: false });
    const queryStateBeforeAuthCompletion = JSON.stringify(stateBeforeAuthCompletion);

    await nextIdentityTab.goto("/auth/complete");
    await expect(nextIdentityTab.getByRole("heading", { name: "Autentikasi selesai" })).toBeVisible();
    await nextIdentityTab.waitForLoadState("networkidle");
    await expect(page.locator("body")).toHaveAttribute("data-remote-session-change-count", "0");
    expect(
      await nextIdentityTab.evaluate(
        () => (window as Window & { __localSessionChangeCount?: number }).__localSessionChangeCount,
      ),
    ).toBe(0);
    await expect.poll(() => queryStateText(page)).toBe(queryStateBeforeAuthCompletion);

    await nextIdentityTab.route("**/api/v1/auth/magic-link/redeem", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ returnPath: "/vaults" }),
      });
    });
    await nextIdentityTab.goto(`/auth/confirm#token=${"b".repeat(43)}&next=${encodeURIComponent("/vaults")}`);
    await expect(nextIdentityTab).toHaveURL(/\/vaults$/);
    await nextIdentityTab.evaluate(() => {
      window.localStorage.setItem("rhasia-scret:session-change", "synthetic-test-barrier");
      window.localStorage.removeItem("rhasia-scret:session-change");
    });
    await expect(page.locator("body")).toHaveAttribute("data-remote-session-change-count", "2");
    await expect
      .poll(async () => {
        const currentState = await queryState(page);
        const currentStatus = await passkeyRecoveryStatusQuery(page);
        return (
          currentState.sessionEpoch > stateBeforeAuthCompletion.sessionEpoch &&
          currentStatus?.status === "success" &&
          currentStatus.data !== undefined &&
          currentStatus.dataUpdatedAt > (statusBeforeAuthCompletion?.dataUpdatedAt ?? 0)
        );
      })
      .toBe(true);
    await expect.poll(() => queryStateText(page)).not.toBe(queryStateBeforeAuthCompletion);
  } finally {
    await nextIdentityTab.close();
  }
});

test("verified email session, Personal Vault initialization, lock, unlock, and logout stay client-safe", async ({
  page,
  context,
  browserName,
}) => {
  const alias = scenarioAlias(browserName, "personal");
  await cleanBrowserE2eUsers([e2eUserEmail(alias)]);
  const observed = observeSensitiveSurfaces(page);
  let keyMaterialCount = 0;

  await test.step("protected routes reject an unauthenticated browser", async () => {
    await page.goto("/vaults");
    await expect(page).toHaveURL(/\/sign-in\?auth=required$/);
  });

  await test.step("a configured verified-email test session reaches first-login setup", async () => {
    await authenticate(context, alias);
    await page.goto("/?to=landing");
    await expect(page).toHaveURL(/\/landing$/);
    await page.goto("/");
    await expect(page).toHaveURL(/\/vaults$/);
    await expect(page.getByRole("heading", { name: "Siapkan Brankas Pribadi" })).toBeVisible();
    await page.getByLabel("Nama Brankas").fill(personalName);
    await verifyContextualHelp(
      page,
      "Buka panduan: Menyiapkan Brankas Pribadi",
      "Menyiapkan Brankas Pribadi",
      "Buat Passphrase Brankas dan kunci",
    );
    await expect(page.getByLabel("Nama Brankas")).toHaveValue(personalName);
    await initializePersonalVault(page, personalName, personalSecret);
    await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible({ timeout: 30_000 });
    const lockedDirectoryPage = await context.newPage();
    try {
      await lockedDirectoryPage.goto("/vaults/manage");
      await expect(
        lockedDirectoryPage.getByRole("heading", {
          name: "Brankas Anda terkunci",
        }),
      ).toBeVisible();
      await expect(lockedDirectoryPage.locator('a[href="/vaults/backup"]')).toHaveCount(0);
      await expect(lockedDirectoryPage.locator('a[href="/vaults/import"]')).toHaveCount(0);
    } finally {
      await lockedDirectoryPage.close();
    }
  });

  await test.step("unlock creates only an in-memory workspace and explicit lock clears key buffers", async () => {
    await unlockVault(page, personalSecret);
    await expect(page.getByRole("heading", { name: "Akun autentikator" }).last()).toBeVisible();
    await expectWorkspaceInspection(page, {
      workspacePresent: true,
      lastClearedAllZero: null,
    });
    keyMaterialCount = await activeWorkspaceKeyMaterialCount(page);
    expect(keyMaterialCount).toBeGreaterThanOrEqual(2);
    await lockVaultFromSettings(page);
    await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible();
    await expectWorkspaceInspection(page, {
      workspacePresent: false,
      lastClearedAllZero: true,
    });
    await unlockVault(page, personalSecret);
  });

  await test.step("logout clears local and cross-tab encrypted state before destroying the browser session", async () => {
    const otherTab = await context.newPage();
    await otherTab.goto("/vaults");
    await unlockVault(otherTab, personalSecret);
    await expectWorkspaceInspection(otherTab, {
      workspacePresent: true,
      lastClearedAllZero: null,
    });

    let releaseLogout = () => {};
    const logoutHeld = new Promise<void>((resolveLogout) => {
      releaseLogout = resolveLogout;
    });
    await page.route("**/auth/logout", async (route) => {
      await logoutHeld;
      await route.continue();
    });
    try {
      await page.getByRole("button", { name: "Pengaturan akun" }).click();
      await page.getByRole("button", { name: "Keluar", exact: true }).click();
      const logout = page.getByRole("dialog").getByRole("button", { name: "Keluar", exact: true }).click();
      await expectWorkspaceInspection(page, {
        workspacePresent: false,
        lastClearedAllZero: true,
      });
      await expectWorkspaceInspection(otherTab, {
        workspacePresent: false,
        lastClearedAllZero: true,
      });
      releaseLogout();
      await logout;
      await expect(page).toHaveURL(/\/sign-in\?auth=signed_out$/);
      await page.goto("/vaults");
      await expect(page).toHaveURL(/\/sign-in\?auth=required$/);
      expect(await persistedApplicationRecordCount(page)).toBe(0);
    } finally {
      releaseLogout();
      await page.unroute("**/auth/logout");
      await otherTab.close();
    }
  });

  await assertNoSensitiveLeak(page, observed, [personalSecret, personalName]);
});

test("QR image and manual TOTP workflows preserve encryption, revisions, recovery, generation, and copy", async ({
  page,
  context,
  browserName,
}) => {
  const alias = scenarioAlias(browserName, "accounts");
  await cleanBrowserE2eUsers([e2eUserEmail(alias)]);
  await authenticate(context, alias);
  const observed = observeSensitiveSurfaces(page);
  await page.goto("/vaults");
  await initializePersonalVault(page, personalName, personalSecret);
  await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Passphrase Brankas", { exact: true })).toBeFocused();
  await unlockVault(page, personalSecret);

  let accountId = "";
  let vaultId = "";
  let latestEncryptedPayload = "";
  let generatedOtp = "";

  await test.step("upload and preview a QR image before encrypted persistence", async () => {
    await page.getByRole("link", { name: "Tambahkan akun autentikator" }).click();
    await attachQrImportImage(page);
    await expect(page.getByRole("heading", { name: "Metadata autentikator" })).toBeVisible();
    await expect(page.getByText("E2E Image", { exact: true })).toBeVisible();
    const responsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        /\/api\/v1\/vaults\/[^/]+\/accounts$/.test(new URL(response.url()).pathname),
    );
    await page.getByRole("button", { name: "Simpan akun" }).click();
    const response = await responsePromise;
    expect(response.status()).toBe(201);
    const created = (await response.json()) as { id: string; revision: number };
    accountId = created.id;
    expect(created.revision).toBe(1);
    vaultId = new URL(response.url()).pathname.split("/")[4] ?? "";
    await expect(page).toHaveURL(/\/vaults$/);
    await expect(page.getByLabel("1 akun")).toBeVisible();
  });

  await test.step("local OTP generation exposes a countdown and copies only on explicit action", async () => {
    const output = page.getByLabel("OTP saat ini").first();
    await expect(output).toHaveText(/\d{3} \d{3}/);
    generatedOtp = ((await output.textContent()) ?? "").replace(/\s/g, "");
    expect(generatedOtp).toMatch(/^\d{6}$/);
    await expect(page.getByLabel(/detik tersisa/).first()).toBeVisible();
    await page.getByRole("button", { name: "Salin OTP untuk image-user, E2E Image" }).click();
    await expect(page.getByText("Disalin", { exact: true })).toBeVisible();
    const copiedOtp = await output.evaluate((element) => ({
      displayed: element.textContent?.replace(/\s/g, "") ?? "",
      clipboard: (window as typeof window & { __RHSIA_E2E_CLIPBOARD__?: string }).__RHSIA_E2E_CLIPBOARD__ ?? "",
    }));
    expect(copiedOtp.clipboard).toBe(copiedOtp.displayed);
    generatedOtp = copiedOtp.clipboard;
  });

  await test.step("the account footer copies its OTP while the options button stays separate", async () => {
    const copyButton = page.getByRole("button", { name: "Salin OTP untuk image-user, E2E Image" });
    const accountCard = copyButton.locator("xpath=..");
    const vaultBadge = accountCard.locator('[data-slot="badge"]').last();
    const vaultBadgeBox = await vaultBadge.boundingBox();
    if (!vaultBadgeBox) throw new Error("The account Vault badge is not visible.");
    const displayedOtp = ((await page.getByLabel("OTP saat ini").first().textContent()) ?? "").replace(/\s/g, "");
    await page.mouse.click(vaultBadgeBox.x + vaultBadgeBox.width / 2, vaultBadgeBox.y + vaultBadgeBox.height / 2);
    await expect(page.getByText("Disalin", { exact: true })).toBeVisible();
    expect(
      await page.evaluate(
        () => (window as typeof window & { __RHSIA_E2E_CLIPBOARD__?: string }).__RHSIA_E2E_CLIPBOARD__ ?? "",
      ),
    ).toBe(displayedOtp);

    await page.evaluate(() => {
      (window as typeof window & { __RHSIA_E2E_CLIPBOARD__?: string }).__RHSIA_E2E_CLIPBOARD__ = "";
    });
    await accountCard.getByRole("button", { name: "Kelola image-user" }).click();
    await expect(page.getByRole("menuitem", { name: "Kelola akun" })).toBeVisible();
    expect(
      await page.evaluate(
        () => (window as typeof window & { __RHSIA_E2E_CLIPBOARD__?: string }).__RHSIA_E2E_CLIPBOARD__ ?? "",
      ),
    ).toBe("");
    await page.keyboard.press("Escape");
  });

  await test.step("manual import warns about a duplicate and requires explicit add-anyway confirmation", async () => {
    await page.getByRole("link", { name: "Tambahkan akun autentikator" }).click();
    await page.getByRole("button", { name: "Opsi lanjutan" }).click();
    await page.getByRole("textbox", { name: "Masukkan URI secara manual" }).fill(imageTotpUri);
    await page.getByRole("button", { name: "Gunakan URI manual" }).click();
    await expect(page.getByRole("heading", { name: "Metadata autentikator" })).toBeVisible();
    await page.getByRole("button", { name: "Simpan akun" }).click();
    await expect(page.getByText("Akun serupa sudah ada")).toBeVisible();
    await page.getByRole("button", { name: "Tetap tambahkan" }).click();
    await expect(page).toHaveURL(/\/vaults$/);
    await expect(page.getByLabel("2 akun")).toBeVisible();
  });

  await test.step("edit increments revision and a stale overwrite remains a distinct conflict", async () => {
    await page.getByRole("button", { name: "Kelola image-user" }).first().click();
    await page.getByRole("menuitem", { name: "Kelola akun" }).click();
    const dialog = page.getByRole("dialog");
    const tagInput = dialog.locator(`#managed-account-tag-${accountId}`);
    const addTagButton = dialog.getByRole("button", { name: "Tambahkan tag", exact: true });

    const label = dialog.getByLabel("Label akun");
    await label.fill(editedAccountName);
    await tagInput.fill(accountTag);
    await addTagButton.click();
    await expect(dialog.getByText(accountTag, { exact: true })).toBeVisible();
    const removeTag = dialog.getByRole("button", { name: `Hapus tag ${accountTag}`, exact: true });
    await expect(removeTag).toBeVisible();
    let releaseAccountUpdate!: () => void;
    let accountUpdateIntercepted!: () => void;
    const waitForAccountUpdate = new Promise<void>((resolve) => {
      accountUpdateIntercepted = resolve;
    });
    const accountUpdateGate = new Promise<void>((resolve) => {
      releaseAccountUpdate = resolve;
    });
    const accountUpdateUrl = `**/api/v1/vaults/${vaultId}/accounts`;
    const pauseAccountUpdate = async (route: import("@playwright/test").Route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      accountUpdateIntercepted();
      await accountUpdateGate;
      await route.continue();
    };
    await page.route(accountUpdateUrl, pauseAccountUpdate);
    const updateResult = await (async () => {
      try {
        const responsePromise = page.waitForResponse(
          (response) =>
            response.request().method() === "PATCH" && response.url().includes(`/api/v1/vaults/${vaultId}/accounts`),
        );
        const saveClick = dialog.getByRole("button", { name: "Simpan akun" }).click();
        await waitForAccountUpdate;
        await expect(dialog.getByRole("button", { name: "Menyimpan…" })).toBeVisible();
        const tagInputVisibleDuringSave = await tagInput.isVisible();
        const removeTagVisibleDuringSave = await removeTag.isVisible();
        releaseAccountUpdate();
        await saveClick;
        return {
          response: await responsePromise,
          tagInputVisibleDuringSave,
          removeTagVisibleDuringSave,
        };
      } finally {
        releaseAccountUpdate();
        await page.unroute(accountUpdateUrl, pauseAccountUpdate);
      }
    })();
    expect(updateResult.tagInputVisibleDuringSave).toBe(true);
    expect(updateResult.removeTagVisibleDuringSave).toBe(true);
    const response = updateResult.response;
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ id: accountId, revision: 2 });
    await expect(page.getByText("Akun diperbarui.")).toBeVisible();
    const requestBody = JSON.parse(response.request().postData() ?? "{}") as {
      encryptedPayload: string;
    };
    latestEncryptedPayload = requestBody.encryptedPayload;
    expect(requestBody.encryptedPayload).not.toContain(accountTag);
    await expect(page.getByRole("article").getByText(accountTag, { exact: true })).toBeVisible();

    const stale = await page.evaluate(
      async ({ id, targetVaultId, encryptedPayload }) => {
        const response = await fetch(`/api/v1/vaults/${targetVaultId}/accounts`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            accountId: id,
            expectedRevision: 1,
            encryptedPayload,
            encryptionVersion: 1,
          }),
        });
        return { status: response.status, body: await response.json() };
      },
      {
        id: accountId,
        targetVaultId: vaultId,
        encryptedPayload: latestEncryptedPayload,
      },
    );
    expect(stale).toEqual({ status: 409, body: { error: "stale_revision" } });
  });

  await test.step("delete and restore preserve edited ciphertext while advancing revision", async () => {
    await page.getByRole("button", { name: "Tutup" }).click();
    await page.getByRole("button", { name: `Kelola ${editedAccountName}` }).click();
    await page.getByRole("menuitem", { name: "Kelola akun" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Hapus akun" }).click();
    const deleteResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" && response.url().includes(`/api/v1/vaults/${vaultId}/accounts`),
    );
    await page.getByRole("dialog").getByRole("button", { name: "Hapus akun", exact: true }).click();
    expect((await deleteResponse).status()).toBe(204);
    await expect(page.getByLabel("1 akun")).toBeVisible();

    const restored = await page.evaluate(
      async ({ id, targetVaultId }) => {
        const response = await fetch(`/api/v1/vaults/${targetVaultId}/accounts`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ accountId: id }),
        });
        return response.status;
      },
      { id: accountId, targetVaultId: vaultId },
    );
    expect(restored).toBe(204);
    const restoredRecord = await page.evaluate(
      async ({ id, targetVaultId }) => {
        const accounts = (await fetch(`/api/v1/vaults/${targetVaultId}/accounts`).then((response) =>
          response.json(),
        )) as Array<{
          id: string;
          encryptedPayload: string;
          encryptionVersion: number;
          revision: number;
        }>;
        return accounts.find((account) => account.id === id);
      },
      { id: accountId, targetVaultId: vaultId },
    );
    expect(restoredRecord).toEqual({
      id: accountId,
      encryptedPayload: latestEncryptedPayload,
      encryptionVersion: 1,
      revision: 4,
    });
    await page.reload();
    await unlockVault(page, personalSecret);
    await expect(page.getByRole("button", { name: `Kelola ${editedAccountName}` })).toBeVisible();
    await expect(page.getByLabel("2 akun")).toBeVisible();
    const searchToggle = page.locator('[data-slot="account-directory-search-toggle"]');
    await searchToggle.click();
    const search = page.getByRole("searchbox", { name: "Cari penerbit atau nama akun" });
    await expect(search).toBeFocused();
    const accountList = page.locator('[data-slot="account-directory-list"]');
    const requestCountBeforeSearch = observed.requests.length;
    await search.fill("image-user");
    await expect(accountList.locator("[data-account-key]")).toHaveCount(2);
    expect(observed.requests).toHaveLength(requestCountBeforeSearch);
    await page.getByRole("button", { name: "Filter akun" }).click();
    const filterOptions = page.locator('[data-slot="dropdown-menu-content"]');
    await filterOptions.getByRole("menuitemcheckbox", { name: accountTag, exact: true }).click();
    await expect(accountList.locator("[data-account-key]")).toHaveCount(1);
    await expect(accountList).toContainText(editedAccountName);
    await expect(accountList.getByRole("button", { name: /Salin OTP untuk image-user, E2E Image/ })).toHaveCount(0);
  });

  await test.step("lock clears an open account manager before the next unlock", async () => {
    await page.goto("/vaults/manage/personal");
    await unlockVault(page, personalSecret);
    const managedAccount = page.getByRole("button", { name: `Kelola E2E Image ${editedAccountName}` });
    await expect(managedAccount).toBeVisible();
    await managedAccount.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("rhasia-scret:lock-local-vault")));
    await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await unlockVault(page, personalSecret);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(managedAccount).toBeVisible();
  });

  await assertNoSensitiveLeak(page, observed, [
    personalSecret,
    personalName,
    imageTotpUri,
    imageTotpSecret,
    "image-user",
    editedAccountName,
    accountTag,
    generatedOtp,
  ]);
});

test("Shared Vault invitations, Viewer boundaries, audit, membership loss, deletion, and restoration use the real stack", async ({
  page,
  context,
  browser,
  browserName,
}) => {
  const ownerAlias = scenarioAlias(browserName, "shared", "owner");
  const leaveAlias = scenarioAlias(browserName, "shared", "viewer-leave");
  const revokeAlias = scenarioAlias(browserName, "shared", "viewer-revoke");
  const aliases = [ownerAlias, leaveAlias, revokeAlias];
  await cleanBrowserE2eUsers(aliases.map(e2eUserEmail));
  const ownerSecret = "e2e shared owner passphrase";
  const leaveSecret = "e2e leave viewer passphrase";
  const revokeSecret = "e2e revoke viewer passphrase";
  const sharedName = "E2E Shared Treasury";
  const observed = observeSensitiveSurfaces(page);
  await authenticate(context, ownerAlias);
  await page.goto("/vaults");
  await initializePersonalVault(page, "Owner Personal Vault", ownerSecret);
  await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible({ timeout: 30_000 });
  await unlockVault(page, ownerSecret);

  const leaveContext = await browser.newContext({ baseURL: baseUrl });
  const revokeContext = await browser.newContext({ baseURL: baseUrl });
  await installMockClipboard(leaveContext);
  await installMockClipboard(revokeContext);
  const leavePage = await leaveContext.newPage();
  const revokePage = await revokeContext.newPage();
  const leaveObserved = observeSensitiveSurfaces(leavePage);
  const revokeObserved = observeSensitiveSurfaces(revokePage);
  try {
    await initializeUserContext(leavePage, leaveContext, leaveAlias, "Leave Personal Vault", leaveSecret);
    await initializeUserContext(revokePage, revokeContext, revokeAlias, "Revoke Personal Vault", revokeSecret);

    let sharedVaultId = "";
    let leaveInvitation = "";
    let pendingInvitation = "";
    let viewerOtp = "";
    await test.step("owner creates an encrypted Shared Vault and account", async () => {
      await page.getByRole("link", { name: "Brankas", exact: true }).click();
      await page.getByRole("link", { name: "Brankas Bersama" }).click();
      await page.getByLabel("Nama Brankas Bersama").fill(sharedName);
      const creationResponse = page.waitForResponse(
        (response) =>
          response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/shared-vaults",
      );
      await page.getByRole("button", { name: "Buat Brankas" }).click();
      const created = (await (await creationResponse).json()) as { id: string };
      sharedVaultId = created.id;
      await expect(page).toHaveURL(new RegExp(`/vaults/manage/${sharedVaultId}$`));
      await page.getByRole("link", { name: "Tambah akun" }).click();
      await page.getByRole("button", { name: "Opsi lanjutan" }).click();
      await page.getByRole("textbox", { name: "Masukkan URI secara manual" }).fill(manualTotpUri);
      await page.getByRole("button", { name: "Gunakan URI manual" }).click();
      await page.getByRole("button", { name: "Simpan akun" }).click();
      await expect(page).toHaveURL(/\/vaults$/);
      await expect(
        page.getByRole("button", {
          name: "Salin OTP untuk manual-user, E2E Manual",
        }),
      ).toBeVisible();
    });

    await test.step("owner activates one Viewer and leaves another invitation pending before rotation", async () => {
      await openSharedManagement(page, ownerSecret, sharedName, sharedVaultId);
      leaveInvitation = await createInvitation(page, e2eUserEmail(leaveAlias));
      expect(leaveInvitation.includes("#")).toBe(true);
      const leaveInvitationSecret = new URL(leaveInvitation).hash.slice(1);
      expect(observed.requests.some((request) => request.includes(leaveInvitationSecret))).toBe(false);
      await redeemInvitation(leavePage, leaveInvitation, leaveSecret, [sharedName, "E2E Manual", "manual-user"]);
      await openSharedManagement(page, ownerSecret, sharedName, sharedVaultId);
      pendingInvitation = await createInvitation(page, e2eUserEmail(revokeAlias));
      expect(pendingInvitation.includes("#")).toBe(true);
      const pendingInvitationSecret = new URL(pendingInvitation).hash.slice(1);
      expect(observed.requests.some((request) => request.includes(pendingInvitationSecret))).toBe(false);
    });

    await test.step("owner rotates the Shared Vault key and User Encryption identity in English", async () => {
      await page.context().addCookies([{ name: "RHSIA_LOCALE", value: "en", url: baseUrl }]);
      await page.goto("/vaults", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: "Your vault is locked" })).toBeVisible({ timeout: 30_000 });
      await unlockVault(page, ownerSecret, "en");
      await page.getByRole("button", { name: "Security", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Rotate User Encryption Key Pair" })).toBeVisible();

      await openSharedManagement(page, ownerSecret, sharedName, sharedVaultId, "en");
      await page.getByRole("tab", { name: "Security" }).click();
      await page.getByRole("button", { name: "Prepare Vault key rotation" }).click();
      await expect(page.getByText(/Key generation 1 will become 2/)).toBeVisible();
      await page.getByRole("button", { name: "Review rotation" }).click();
      await page.getByRole("button", { name: "Rotate Vault key" }).click();
      await expect(page.getByRole("status").filter({ hasText: "The Vault Encryption Key was rotated" })).toBeVisible({
        timeout: 60_000,
      });

      await page.goto("/vaults", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: "Your vault is locked" })).toBeVisible({ timeout: 30_000 });
      await unlockVault(page, ownerSecret, "en");
      await page.getByRole("button", { name: "Security", exact: true }).click();
      await page.getByRole("button", { name: "Prepare key-pair rotation" }).click();
      const preparationMessage = page.getByText(/Shared Vault membership will be updated/);
      const preparationOutcome = await Promise.race([
        preparationMessage.waitFor({ state: "visible" }).then(() => "prepared" as const),
        page
          .getByRole("alert")
          .waitFor({ state: "visible" })
          .then(() => "failed" as const),
      ]);
      expect(preparationOutcome, "User Encryption rotation must prepare without failure").toBe("prepared");
      await expect(preparationMessage).toBeVisible();
      await page.getByRole("button", { name: "Review rotation" }).click();
      await page.getByRole("button", { name: "Rotate key pair" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "The User Encryption Key Pair was rotated" }),
      ).toBeVisible({ timeout: 60_000 });
      await page.context().addCookies([{ name: "RHSIA_LOCALE", value: "id", url: baseUrl }]);
      await page.goto("/vaults", { waitUntil: "domcontentloaded" });
    });

    await test.step("Vault-key rotation invalidates the pending invitation package", async () => {
      await expectInvitationInvalidated(revokePage, pendingInvitation, revokeSecret);
    });

    await test.step("an already-active Viewer retains access and cannot enumerate owner surfaces", async () => {
      await leavePage.goto("/vaults", { waitUntil: "domcontentloaded" });
      await unlockVault(leavePage, leaveSecret);
      const copyResponse = leavePage.waitForResponse(
        (response) =>
          response.request().method() === "POST" &&
          response.url().includes(`/api/v1/shared-vaults/${sharedVaultId}/audit-events`),
      );
      const otp = leavePage.getByLabel("OTP saat ini").first();
      await expect(otp).toHaveText(/\d{4} \d{4}/);
      viewerOtp = ((await otp.textContent()) ?? "").replace(/\s/g, "");
      await leavePage
        .getByRole("button", {
          name: "Salin OTP untuk manual-user, E2E Manual",
        })
        .click();
      expect((await copyResponse).status()).toBe(204);

      const denied = await leavePage.evaluate(
        async ({ vaultId }) => {
          const [participants, audit, accountMutation, invitationMutation, memberMutation, bundleResponse] =
            await Promise.all([
              fetch(`/api/v1/shared-vaults/${vaultId}/participants`),
              fetch(`/api/v1/shared-vaults/${vaultId}/audit-events`),
              fetch(`/api/v1/shared-vaults/${vaultId}/accounts`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  encryptedPayload: btoa(String.fromCharCode(1, ...Array(28).fill(0))),
                  encryptionVersion: 1,
                  expectedKeyVersion: 2,
                }),
              }),
              fetch(`/api/v1/shared-vaults/${vaultId}/share-links`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  recipientEmail: "owner@browser-e2e.test",
                  linkVerifier: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
                  encryptedPackage: "AQEBAQEBAQEBAQEBAQEBAQE=",
                  expectedKeyVersion: 2,
                }),
              }),
              fetch(`/api/v1/shared-vaults/${vaultId}/members/00000000-0000-4000-8000-000000000000`, {
                method: "DELETE",
              }),
              fetch("/api/v1/sync/workspace-bundle"),
            ]);
          const bundle = (await bundleResponse.json()) as {
            sharedVaults: Array<Record<string, unknown>>;
          };
          const sharedVault = bundle.sharedVaults.find((vault) => vault.vaultId === vaultId);
          return {
            participants: participants.status,
            audit: audit.status,
            accountMutation: accountMutation.status,
            invitationMutation: invitationMutation.status,
            memberMutation: memberMutation.status,
            sharedVaultFields: sharedVault ? Object.keys(sharedVault).sort() : [],
          };
        },
        { vaultId: sharedVaultId },
      );
      expect(denied).toEqual({
        participants: 404,
        audit: 404,
        accountMutation: 403,
        invitationMutation: 404,
        memberMutation: 404,
        sharedVaultFields: [
          "accounts",
          "effectiveAccountPermissions",
          "encryptedName",
          "encryptedVaultKey",
          "encryptionVersion",
          "keyVersion",
          "lifecycle",
          "role",
          "vaultId",
        ],
      });

      const requestCountBeforeViewerManagement = leaveObserved.requests.length;
      await leavePage.getByRole("link", { name: "Brankas", exact: true }).click();
      await leavePage.getByRole("link", { name: sharedName }).click();
      await expect(leavePage.getByText("Izin akun Anda")).toBeVisible();
      await expect(getManagementTab(leavePage, /(Undangan|Invitations)/i)).toHaveCount(0);
      await expect(getManagementTab(leavePage, /Audit/i)).toHaveCount(0);
      await expect(leavePage.getByRole("link", { name: "Tambah akun" })).toHaveCount(0);
      expect(
        leaveObserved.requests
          .slice(requestCountBeforeViewerManagement)
          .some((request) => request.includes("/participants") || request.includes("/audit-events")),
      ).toBe(false);
    });

    await test.step("Vault defaults and per-member overrides independently authorize Viewer account changes", async () => {
      await openSharedManagement(page, ownerSecret, sharedName, sharedVaultId);
      await page.getByRole("button", { name: /Izin akun bawaan anggota/ }).click();
      await page.locator("#vault-default-canAddAccounts").click();
      const defaultsResponse = page.waitForResponse(
        (response) =>
          response.request().method() === "PATCH" &&
          response.url().endsWith(`/api/v1/shared-vaults/${sharedVaultId}/member-permissions`),
      );
      const saveDefaultsButton = page.getByRole("button", { name: "Simpan bawaan anggota" });
      await saveDefaultsButton.click();
      expect((await defaultsResponse).status()).toBe(200);
      await expect(saveDefaultsButton).toBeEnabled();
      await getManagementTab(page, /(Undangan|Invitations)/i)
        .first()
        .click();
      await page.getByLabel(`Atur izin akun untuk ${e2eUserEmail(leaveAlias)}`).click();
      await page.getByLabel("Ubah akun").selectOption("ALLOW");
      await page.getByLabel("Hapus akun").selectOption("DENY");
      const memberPermissionsResponse = page.waitForResponse(
        (response) =>
          response.request().method() === "PATCH" &&
          response.url().includes(`/api/v1/shared-vaults/${sharedVaultId}/members/`),
      );
      await page.getByRole("button", { name: "Simpan izin anggota" }).click();
      expect((await memberPermissionsResponse).status()).toBe(200);

      await leavePage.goto("/vaults");
      await unlockVault(leavePage, leaveSecret);
      await leavePage.getByRole("link", { name: "Brankas", exact: true }).click();
      await leavePage.getByRole("link", { name: sharedName }).click();
      await expect(leavePage.getByRole("link", { name: "Tambah akun" })).toBeVisible();
      await expect(leavePage.getByText("Dapat menambah")).toBeVisible();
      await expect(leavePage.getByText("Dapat mengubah")).toBeVisible();
      await expect(leavePage.getByText("Dapat menghapus")).toHaveCount(0);

      await leavePage.getByRole("link", { name: "Tambah akun" }).click();
      await leavePage.getByRole("button", { name: "Opsi lanjutan" }).click();
      await leavePage.getByRole("textbox", { name: "Masukkan URI secara manual" }).fill(imageTotpUri);
      await leavePage.getByRole("button", { name: "Gunakan URI manual" }).click();
      await leavePage.getByRole("button", { name: "Simpan akun" }).click();
      await expect(
        leavePage.getByRole("button", {
          name: "Salin OTP untuk image-user, E2E Image",
        }),
      ).toBeVisible();

      await leavePage.getByRole("link", { name: "Brankas", exact: true }).click();
      await leavePage.getByRole("link", { name: sharedName }).click();
      const manageAccount = leavePage.getByRole("button", { name: "Kelola E2E Image image-user" });
      await expect(manageAccount).toBeVisible();
      await manageAccount.click();
      const label = leavePage.getByRole("dialog").getByLabel("Label akun");
      await label.fill("image-user-member-edited");
      const editResponse = leavePage.waitForResponse(
        (response) =>
          response.request().method() === "PATCH" &&
          response.url().endsWith(`/api/v1/shared-vaults/${sharedVaultId}/accounts`),
      );
      await leavePage.getByRole("dialog").getByRole("button", { name: "Simpan akun" }).click();
      expect((await editResponse).status()).toBe(200);
      await expect(leavePage.getByText("Akun diperbarui.")).toBeVisible();

      const deleteStatus = await leavePage.evaluate(
        async ({ vaultId }) => {
          const bundle = (await fetch("/api/v1/sync/workspace-bundle").then((response) => response.json())) as {
            sharedVaults: Array<{
              vaultId: string;
              accounts: Array<{ id: string; revision: number }>;
            }>;
          };
          const account = bundle.sharedVaults.find((vault) => vault.vaultId === vaultId)?.accounts[0];
          if (!account) return 0;
          return (
            await fetch(`/api/v1/shared-vaults/${vaultId}/accounts`, {
              method: "DELETE",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                accountId: account.id,
                expectedRevision: account.revision,
              }),
            })
          ).status;
        },
        { vaultId: sharedVaultId },
      );
      expect(deleteStatus).toBe(403);
    });

    await test.step("Viewer leave removes access on the next authorized reconciliation", async () => {
      const status = await leavePage.evaluate(
        async ({ vaultId }) =>
          (
            await fetch(`/api/v1/shared-vaults/${vaultId}/leave`, {
              method: "POST",
            })
          ).status,
        { vaultId: sharedVaultId },
      );
      expect(status).toBe(204);
      await leavePage.goto("/vaults");
      await unlockVault(leavePage, leaveSecret);
      await expect(leavePage.getByText(sharedName, { exact: true })).toHaveCount(0);
      await expect(
        leavePage.getByRole("button", {
          name: "Salin OTP untuk manual-user, E2E Manual",
        }),
      ).toHaveCount(0);
    });

    await test.step("a fresh recipient invitation can be redeemed and access revoked by the owner", async () => {
      await openSharedManagement(page, ownerSecret, sharedName, sharedVaultId);
      const replacementInvitation = await createInvitation(page, e2eUserEmail(revokeAlias));
      await redeemInvitation(revokePage, replacementInvitation, revokeSecret, [
        sharedName,
        "E2E Manual",
        "manual-user",
      ]);
      await openSharedManagement(page, ownerSecret, sharedName, sharedVaultId);
      await getManagementTab(page, /(Undangan|Invitations)/i)
        .first()
        .click();
      const revokeEmail = e2eUserEmail(revokeAlias);
      const revokeParticipant = page.getByRole("listitem").filter({ hasText: revokeEmail });
      await expect(revokeParticipant.getByText("Anggota aktif")).toBeVisible();
      await page.getByRole("button", { name: `Hapus ${revokeEmail}` }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Cabut akses" }).click();
      await expect(page.getByText(revokeEmail, { exact: true })).toHaveCount(0);
      await revokePage.goto("/vaults");
      await unlockVault(revokePage, revokeSecret);
      await expect(revokePage.getByText(sharedName, { exact: true })).toHaveCount(0);
    });

    await test.step("owner sees redacted audit transport without plaintext labels or OTPs", async () => {
      await openSharedManagement(page, ownerSecret, sharedName, sharedVaultId);
      const auditResponse = page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          response.url().includes(`/api/v1/vaults/${sharedVaultId}/audit-events`),
      );
      await getManagementTab(page, /Audit/i).first().click();
      await expect(page.getByText("Akun autentikator disalin")).toBeVisible();
      const auditBody = await (await auditResponse).text();
      expect(auditBody).not.toContain("E2E Manual");
      expect(auditBody).not.toContain("manual-user");
      expect(auditBody).not.toContain(viewerOtp);
    });

    await test.step("Shared Vault deletion restores, while Personal Vault deletion is impossible", async () => {
      const outcomes = await page.evaluate(
        async ({ vaultId }) => {
          const personal = (await fetch("/api/v1/personal-vault").then((response) => response.json())) as {
            id: string;
          };
          const personalDelete = await fetch(`/api/v1/shared-vaults/${personal.id}/lifecycle`, { method: "DELETE" });
          const deleted = await fetch(`/api/v1/shared-vaults/${vaultId}/lifecycle`, { method: "DELETE" });
          const restored = await fetch(`/api/v1/shared-vaults/${vaultId}/lifecycle`, { method: "POST" });
          return {
            personalDelete: personalDelete.status,
            deleted: deleted.status,
            restored: restored.status,
          };
        },
        { vaultId: sharedVaultId },
      );
      expect(outcomes).toEqual({
        personalDelete: 404,
        deleted: 204,
        restored: 204,
      });
      await page.goto("/vaults");
      await unlockVault(page, ownerSecret);
      await expect(
        page.getByRole("button", {
          name: "Salin OTP untuk manual-user, E2E Manual",
        }),
      ).toBeVisible();
    });

    await assertNoSensitiveLeak(page, observed, [
      ownerSecret,
      sharedName,
      manualTotpUri,
      manualTotpSecret,
      "manual-user",
      viewerOtp,
      leaveInvitation.split("#")[1] ?? "",
    ]);
    await assertNoSensitiveLeak(leavePage, leaveObserved, [
      leaveSecret,
      sharedName,
      manualTotpUri,
      manualTotpSecret,
      "manual-user",
      viewerOtp,
    ]);
    await assertNoSensitiveLeak(revokePage, revokeObserved, [
      revokeSecret,
      sharedName,
      manualTotpUri,
      manualTotpSecret,
      "manual-user",
    ]);
  } finally {
    await leaveContext.close();
    await revokeContext.close();
  }
});

test("an expired invitation can be replaced and accepted in a fresh recipient session", async ({
  page,
  context,
  browser,
  browserName,
}) => {
  const ownerAlias = scenarioAlias(browserName, "invitation-onboarding", "owner");
  const recipientAlias = scenarioAlias(browserName, "invitation-onboarding", "viewer-leave");
  const ownerSecret = "e2e invitation owner passphrase";
  const recipientSecret = "e2e invitation recipient passphrase";
  const ownerVaultName = "E2E Invitation Owner Vault";
  const recipientEmail = e2eUserEmail(recipientAlias);
  await cleanBrowserE2eUsers([e2eUserEmail(ownerAlias), recipientEmail]);
  await authenticate(context, ownerAlias);
  await page.goto("/vaults");
  await initializePersonalVault(page, "E2E Invitation Owner Personal Vault", ownerSecret);
  await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible({ timeout: 30_000 });
  await unlockVault(page, ownerSecret);

  await page.getByRole("link", { name: "Brankas", exact: true }).click();
  await page.getByRole("link", { name: "Brankas Bersama" }).click();
  await page.getByLabel("Nama Brankas Bersama").fill(ownerVaultName);
  await page.getByRole("button", { name: "Buat Brankas" }).click();
  await expect(page).toHaveURL(/\/vaults\/manage\/(?!new(?:$|\/))[A-Za-z0-9_-]+$/);
  const sharedVaultId = new URL(page.url()).pathname.split("/").at(-1);
  if (!sharedVaultId) throw new Error("Shared Vault ID was not present after creation.");
  const observed = observeSensitiveSurfaces(page);
  const expiredInvitation = await createInvitation(page, recipientEmail);
  await expireBrowserE2eInvitation(recipientEmail);
  await openSharedManagement(page, ownerSecret, ownerVaultName, sharedVaultId);
  const replacementInvitation = await reinviteExpiredInvitation(page, recipientEmail);
  expect(replacementInvitation !== expiredInvitation).toBe(true);
  for (const invitation of [expiredInvitation, replacementInvitation]) {
    expect(invitation.includes("#")).toBe(true);
    const secret = new URL(invitation).hash.slice(1);
    expect(observed.requests.some((request) => request.includes(secret))).toBe(false);
  }

  const recipientContext = await browser.newContext({ baseURL: baseUrl });
  const recipientPage = await recipientContext.newPage();
  try {
    await authenticate(recipientContext, recipientAlias);
    await openInvitationLink(recipientPage, expiredInvitation);
    await expect.poll(() => safePagePath(recipientPage)).toBe("/vaults/invitations/redeem");
    await expect(recipientPage.getByRole("heading", { name: "Siapkan Brankas Pribadi" })).toBeVisible();
    await initializePersonalVault(recipientPage, "E2E Invitation Recipient Personal Vault", recipientSecret);
    await expect.poll(() => safePagePath(recipientPage)).toBe("/vaults/invitations/redeem");
    await expect(recipientPage.getByRole("textbox", { name: "Passphrase Brankas", exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await unlockVault(recipientPage, recipientSecret);
    const acceptExpiredInvitation = recipientPage.getByRole("button", { name: "Terima undangan" });
    await expect(acceptExpiredInvitation).toBeVisible({ timeout: 30_000 });
    await expect(acceptExpiredInvitation).toBeEnabled();
    await verifyContextualHelp(
      recipientPage,
      "Buka panduan: Undangan Brankas Bersama",
      "Undangan Brankas Bersama",
      "Penerima harus masuk dengan email terverifikasi yang cocok",
    );
    await expectCurrentInvitationInvalidated(recipientPage);

    const replacementPage = await recipientContext.newPage();
    await openInvitationLink(replacementPage, replacementInvitation, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    const recipientPassphrase = replacementPage.getByRole("textbox", { name: "Passphrase Brankas", exact: true });
    const acceptReplacement = replacementPage.getByRole("button", {
      name: /Terima undangan|Menerima undangan|Accept invitation|Accepting invitation/i,
    });
    const workspaceState = await Promise.race([
      recipientPassphrase
        .waitFor({ state: "visible", timeout: 30_000 })
        .then(() => "locked" as const)
        .catch(() => null),
      acceptReplacement
        .waitFor({ state: "visible", timeout: 30_000 })
        .then(() => "unlocked" as const)
        .catch(() => null),
    ]);
    if (workspaceState === null) throw new Error("Replacement invitation did not reach an unlocked or locked state.");
    if (workspaceState === "locked") await unlockVault(replacementPage, recipientSecret);
    await expect(acceptReplacement).toBeEnabled();
    await expect(replacementPage.getByRole("alert").filter({ hasText: /undangan tidak dapat digunakan/i })).toHaveCount(
      0,
    );
    await replacementPage.route("**/api/v1/secure-share-links", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
      await route.fulfill({ response });
    });
    const redemptionResponse = replacementPage.waitForResponse(
      (response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/secure-share-links",
    );
    await acceptReplacement.click({ noWaitAfter: true });
    await expect(acceptReplacement).toBeDisabled();
    await expect(acceptReplacement).toBeVisible();
    await expect(acceptReplacement).toHaveAttribute("aria-busy", "true");
    expect((await redemptionResponse).status()).toBe(204);
    await expect.poll(() => safePagePath(replacementPage), { timeout: 30_000 }).toBe("/vaults");
    await expect(replacementPage.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible({
      timeout: 30_000,
    });
    await unlockVault(replacementPage, recipientSecret);
    await replacementPage.getByRole("link", { name: "Brankas", exact: true }).click();
    await expect(replacementPage.getByText(ownerVaultName, { exact: true })).toBeVisible({ timeout: 30_000 });
  } finally {
    await recipientContext.close();
  }
});

test("a passwordless invitation recipient keeps the invitation through Personal Vault setup", async ({
  page,
  context,
  browser,
  browserName,
}) => {
  const ownerAlias = scenarioAlias(browserName, "invitation-auth-flow", "owner");
  const recipientAlias = scenarioAlias(browserName, "invitation-auth-flow", "viewer-leave");
  const ownerSecret = "e2e passwordless invitation owner passphrase";
  const recipientSecret = "e2e passwordless invitation recipient passphrase";
  await cleanBrowserE2eUsers([e2eUserEmail(ownerAlias), e2eUserEmail(recipientAlias)]);
  await authenticate(context, ownerAlias);
  await page.goto("/vaults");
  await initializePersonalVault(page, "E2E Passwordless Invitation Owner Vault", ownerSecret);
  await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible({ timeout: 30_000 });
  await unlockVault(page, ownerSecret);
  await page.getByRole("link", { name: "Brankas", exact: true }).click();
  await page.getByRole("link", { name: "Brankas Bersama" }).click();
  await page.getByLabel("Nama Brankas Bersama").fill("E2E Passwordless Invitation Shared Vault");
  await page.getByRole("button", { name: "Buat Brankas" }).click();
  await expect(page).toHaveURL(/\/vaults\/manage\/[A-Za-z0-9_-]+$/);
  const invitation = await createInvitation(page, e2eUserEmail(recipientAlias));

  const recipientContext = await browser.newContext({ baseURL: baseUrl });
  const signInPage = await recipientContext.newPage();
  const callbackPage = await recipientContext.newPage();
  let callbackRedemptionRequestCount = 0;
  callbackPage.on("request", (request) => {
    if (request.method() !== "POST") return;
    if (new URL(request.url()).pathname === "/api/v1/secure-share-links") callbackRedemptionRequestCount += 1;
  });
  try {
    await openInvitationLink(signInPage, invitation);
    await expect(signInPage.locator("#email")).toBeVisible();
    await expect.poll(() => safePagePath(signInPage)).toMatch(/^\/sign-in\?[^#]+$/);
    await expect.poll(() => isPageFragmentCleared(signInPage)).toBe(true);
    await callbackPage.route("**/api/v1/auth/magic-link/redeem", async (route) => {
      await recipientContext.addCookies([
        {
          name: "rhsia-e2e-session",
          value: recipientAlias,
          url: baseUrl,
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ returnPath: "/vaults/invitations/redeem" }),
      });
    });
    try {
      await callbackPage.goto(
        `/auth/confirm#token=${"a".repeat(43)}&next=${encodeURIComponent("/vaults/invitations/redeem")}`,
      );
    } catch {
      throw new Error("Could not open the synthetic authentication callback.");
    }
    await expect.poll(() => safePagePath(callbackPage)).toBe("/auth/complete");
    await expect.poll(() => safePagePath(signInPage)).toBe("/vaults/invitations/redeem");
    await expect(signInPage.getByRole("heading", { name: "Siapkan Brankas Pribadi" })).toBeVisible({
      timeout: 30_000,
    });
    await initializePersonalVault(signInPage, "E2E Passwordless Invitation Recipient Vault", recipientSecret);
    await expect.poll(() => safePagePath(signInPage)).toBe("/vaults/invitations/redeem");
    await expect(signInPage.getByRole("textbox", { name: "Passphrase Brankas", exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await unlockVault(signInPage, recipientSecret);
    const acceptInvitation = signInPage.getByRole("button", { name: "Terima undangan" });
    await expect(acceptInvitation).toBeVisible({ timeout: 30_000 });
    await expect(acceptInvitation).toBeEnabled();
    const redemptionResponse = signInPage.waitForResponse(
      (response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/secure-share-links",
    );
    await acceptInvitation.click();
    expect((await redemptionResponse).status()).toBe(204);
    await expect.poll(() => safePagePath(signInPage), { timeout: 30_000 }).toBe("/vaults");
    expect(callbackRedemptionRequestCount).toBe(0);
  } finally {
    await recipientContext.close();
  }
});

test("English setup, unlock, account creation, and OTP smoke use the real stack", async ({
  page,
  context,
  browserName,
}) => {
  const alias = scenarioAlias(browserName, "english");
  await cleanBrowserE2eUsers([e2eUserEmail(alias)]);
  await authenticate(context, alias);
  await context.addCookies([{ name: "RHSIA_LOCALE", value: "en", url: baseUrl, sameSite: "Lax" }]);

  const secret = "e2e english vault passphrase";
  await page.goto("/vaults");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByLabel("Vault name").fill("");
  await page.getByRole("button", { name: "Secure Personal Vault" }).click();
  await expect(page.getByText("Vault name is required.")).toBeVisible();
  await page.getByLabel("Vault name").fill("E2E English Personal Vault");
  await page.getByLabel("Create your own").click();
  const setupPassphrase = page.getByRole("textbox", { name: "Your Vault Passphrase", exact: true });
  const setupConfirmation = page.getByRole("textbox", { name: "Re-enter your Vault Passphrase" });
  await setupPassphrase.fill(secret);
  await setupConfirmation.fill(secret);
  await page.getByLabel(/I understand that without an access-recovery key/).click();
  await verifyContextualHelp(
    page,
    "Open guide: Set up your Personal Vault",
    "Set up your Personal Vault",
    "Create a Vault Passphrase and keys",
  );
  await expect(page.getByLabel("Vault name")).toHaveValue("E2E English Personal Vault");
  await expect(setupPassphrase).toHaveValue(secret);
  await expect(setupConfirmation).toHaveValue(secret);
  await page.getByRole("button", { name: "Secure Personal Vault" }).click();

  await expect(page.getByRole("heading", { name: "Your vault is locked" })).toBeVisible({ timeout: 30_000 });
  const unlockPassphrase = page.getByRole("textbox", { name: "Vault Passphrase", exact: true });
  await unlockPassphrase.fill(secret);
  await verifyContextualHelp(
    page,
    "Open guide: Unlock your Vault session",
    "Unlock your Vault session",
    "Unlock Vault content in your browser",
  );
  await expect(unlockPassphrase).toHaveValue(secret);
  await page.getByRole("button", { name: "Unlock Vault" }).click();
  await expectVaultLockAction(page, "en");

  await page.getByRole("link", { name: "Add authenticator account" }).click();
  await verifyContextualHelp(
    page,
    "Open guide: Import an Authenticator Account",
    "Import an Authenticator Account",
    "Scan a QR code, choose a QR image, or enter a TOTP URI",
  );
  await attachQrImportImage(page);
  await expect(page.getByRole("heading", { name: "Authenticator metadata" })).toBeVisible();
  const importedAccountName = page.getByRole("textbox", { name: "Account label" });
  await verifyContextualHelp(
    page,
    "Open guide: Import an Authenticator Account",
    "Import an Authenticator Account",
    "An account is created only when saved",
  );
  await expect(importedAccountName).toHaveValue("image-user");
  await page.getByRole("button", { name: "Save account" }).click();
  await expect(page).toHaveURL(/\/vaults$/);
  await expect(page.getByLabel("Current OTP")).toHaveText(/\d{3} \d{3}/);
  await page.getByRole("button", { name: "Copy OTP for image-user, E2E Image" }).click();
  await expect(page.getByText("Copied", { exact: true })).toBeVisible();
});

test("Passkey-assisted enrollment and unlock release the local package only after verification with fallback", async ({
  page,
  context,
  browserName,
}) => {
  const alias = scenarioAlias(browserName, "passkey");
  await cleanBrowserE2eUsers([e2eUserEmail(alias)]);
  await installMockPasskey(page, browserName);
  await authenticate(context, alias);
  const observed = observeSensitiveSurfaces(page);
  const secret = "e2e passkey fallback passphrase";
  const vaultName = "E2E Passkey Personal Vault";
  await page.goto("/vaults");
  await initializePersonalVault(page, vaultName, secret);
  await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible({ timeout: 30_000 });
  await unlockVault(page, secret);

  await test.step("enrollment stores only an opaque recovery package after PRF verification", async () => {
    await page.getByRole("button", { name: "Keamanan", exact: true }).click();
    await expect(page.getByRole("button", { name: "Aktifkan pemulihan kunci akses" })).toBeVisible();
    await page.getByRole("button", { name: "Aktifkan pemulihan kunci akses" }).click();
    await expect(page.getByText("Pemulihan kunci akses aktif")).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole("dialog", { name: "Keamanan brankas" }).press("Escape");
    await expect(page.getByRole("dialog", { name: "Keamanan brankas" })).toHaveCount(0);
  });

  await test.step("verified passkey unlock opens the current authorized bundle", async () => {
    await lockVaultFromSettings(page);
    await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Buka dengan passkey" })).toBeVisible();
    await page.getByRole("button", { name: "Buka dengan passkey" }).click();
    await expectVaultLockAction(page, "id", 30_000);
  });

  await test.step("unsupported verification fails without key release and the Vault Unlock Secret still works", async () => {
    await lockVaultFromSettings(page);
    await page.evaluate(() => {
      Object.defineProperty(window, "PublicKeyCredential", {
        configurable: true,
        value: undefined,
      });
      Object.defineProperty(navigator, "credentials", {
        configurable: true,
        value: {
          get: async () => {
            throw new DOMException("Unsupported", "NotSupportedError");
          },
        },
      });
    });
    await page.getByRole("button", { name: "Buka dengan passkey" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Passkey tidak dapat membuka brankas" })).toBeVisible();
    await unlockVault(page, secret);
  });

  await assertNoSensitiveLeak(page, observed, [secret, vaultName]);
});

async function initializeUserContext(
  page: Page,
  context: BrowserContext,
  alias: string,
  name: string,
  secret: string,
): Promise<void> {
  await authenticate(context, alias);
  await page.goto("/vaults");
  await initializePersonalVault(page, name, secret);
  await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible({ timeout: 30_000 });
}

async function attachQrImportImage(page: Page): Promise<void> {
  const qrInput = page.locator("#qr-image");
  const advancedOptions = page.getByRole("button", {
    name: /(Opsi lanjutan|Advanced options)/i,
  });
  const qrFixture = resolve(process.cwd(), "src/tests/browser/fixtures/e2e-totp-qr.svg");

  if ((await qrInput.count()) === 0) {
    await advancedOptions.click();
    await qrInput.waitFor({ state: "attached", timeout: 30_000 });
  }

  await qrInput.setInputFiles(qrFixture).catch(async () => {
    await advancedOptions.click();
    await qrInput.waitFor({ state: "attached", timeout: 30_000 });
    await qrInput.setInputFiles(qrFixture);
  });
}

async function openSharedManagement(
  page: Page,
  secret: string,
  sharedName: string,
  sharedVaultId?: string,
  locale: "id" | "en" = "id",
): Promise<void> {
  const tabBar = page.locator('[data-slot="tabs-list"] [data-slot="tabs-trigger"]');
  const passphraseInput = page.getByRole("textbox", {
    name: /^(Passphrase Brankas|Vault Passphrase)$/,
  });

  if (sharedVaultId) {
    // The unlocked workspace is in-memory; reloading this route after unlock would lock it again.
    await page.goto(`/vaults/manage/${sharedVaultId}`, { waitUntil: "domcontentloaded" });
    const initialState = await sharedManagementState(page, tabBar, passphraseInput, 30_000);
    if (initialState === "locked") await unlockVault(page, secret, locale);
    await expect(page).toHaveURL(new RegExp(`/vaults/manage/${sharedVaultId}$`));
    await expectSharedManagementUnlocked(page, tabBar, passphraseInput, secret, 60_000, locale);
    await tabBar.first().scrollIntoViewIfNeeded();
    await expect(tabBar.first()).toBeVisible({ timeout: 30_000 });
    return;
  }

  const sharedVaultLink = page.getByRole("link", { name: sharedName });
  const lockHeading = page.getByRole("heading", { name: "Brankas Anda terkunci" });
  const sharedVaultTab = page.getByRole("link", {
    name: /(Brankas Bersama|Shared Vaults|Shared vaults)/i,
  });
  const vaultsLink = page.getByRole("link", { name: "Brankas", exact: true });
  await page.goto("/vaults", { waitUntil: "domcontentloaded" });
  if (await lockHeading.isVisible()) await unlockVault(page, secret);
  if (await vaultsLink.isVisible()) {
    await vaultsLink.click();
    if (!/\/vaults\/manage\/?$/.test(new URL(page.url()).pathname)) {
      await page.goto("/vaults/manage", { waitUntil: "domcontentloaded" });
    }
  } else {
    await page.goto("/vaults/manage", { waitUntil: "domcontentloaded" });
  }
  if (!(await sharedVaultLink.isVisible()) && (await sharedVaultTab.isVisible())) {
    await sharedVaultTab.click();
  }

  await expect(sharedVaultLink).toBeVisible({ timeout: 30_000 });
  await sharedVaultLink.click();
  await expect(page).toHaveURL(/\/vaults\/manage\/[^/]+$/);
  await expectSharedManagementUnlocked(page, tabBar, passphraseInput, secret, 60_000, locale);
  await tabBar.first().scrollIntoViewIfNeeded();
  await expect(tabBar.first()).toBeVisible({ timeout: 30_000 });
}

async function sharedManagementState(
  page: Page,
  tabBar: ReturnType<Page["locator"]>,
  passphraseInput: ReturnType<Page["getByRole"]>,
  timeout = 60_000,
): Promise<"locked" | "unlocked" | "unknown"> {
  const state = await Promise.race([
    passphraseInput
      .waitFor({ state: "visible", timeout })
      .then(() => "locked" as const)
      .catch(() => null),
    tabBar
      .first()
      .waitFor({ state: "visible", timeout })
      .then(() => "unlocked" as const)
      .catch(() => null),
  ]);
  return state ?? "unknown";
}

async function expectSharedManagementUnlocked(
  page: Page,
  tabBar: ReturnType<Page["locator"]>,
  passphraseInput: ReturnType<Page["getByRole"]>,
  secret: string,
  timeout = 60_000,
  locale: "id" | "en" = "id",
): Promise<void> {
  let state = await sharedManagementState(page, tabBar, passphraseInput, timeout);
  if (state === "locked") {
    await unlockVault(page, secret, locale);
    state = await sharedManagementState(page, tabBar, passphraseInput, timeout);
  }
  if (state === "locked") {
    const status = await page
      .getByRole("alert")
      .first()
      .textContent()
      .catch(() => null);
    throw new Error(`Shared Vault management page is still locked after navigation${status ? `: ${status}` : ""}.`);
  }
  if (state === "unknown") {
    throw new Error("Shared Vault management page did not reach a stable unlocked state.");
  }
  expect(state).toBe("unlocked");
  await expect(page.getByRole("heading", { name: /Brankas Anda terkunci|Your vault is locked/ })).toBeHidden({
    timeout,
  });
}

function getManagementTab(page: Page, name: string | RegExp): Locator {
  const byDataSlot = page.locator('[data-slot="tabs-trigger"]').filter({ hasText: name });
  const byRole = page.getByRole("tab", { name });
  const byButton = page.getByRole("button", { name });
  return byDataSlot.or(byRole).or(byButton);
}

async function createInvitation(page: Page, email: string): Promise<string> {
  let link = "";
  try {
    const invitationsTab = page
      .locator('[data-slot="tabs-list"] [data-slot="tabs-trigger"]')
      .filter({ hasText: /(Undangan|Invitations)/i })
      .or(page.getByRole("button", { name: /(Undangan|Invitations)/i }));
    await invitationsTab.first().waitFor({ state: "visible", timeout: 15_000 });
    await invitationsTab.first().click();
    await page.getByLabel("Email penerima").fill(email);
    await page.getByRole("button", { name: "Buat undangan" }).click();
    const output = page.getByLabel("Tautan undangan aman");
    await expect(output).toBeVisible();
    link = ((await output.textContent()) ?? "").trim();
    await page.getByRole("button", { name: "Batal", exact: true }).click();
  } finally {
    await leaveInvitationOwnerScreen(page);
  }
  return link;
}

async function reinviteExpiredInvitation(page: Page, email: string): Promise<string> {
  let link = "";
  try {
    const invitationsTab = page
      .locator('[data-slot="tabs-list"] [data-slot="tabs-trigger"]')
      .filter({ hasText: /(Undangan|Invitations)/i })
      .or(page.getByRole("button", { name: /(Undangan|Invitations)/i }));
    await invitationsTab.first().waitFor({ state: "visible", timeout: 15_000 });
    await invitationsTab.first().click();
    const invitationRow = page.locator("li").filter({ hasText: email });
    await expect(invitationRow).toContainText(/Kedaluwarsa|Expired/i);
    await invitationRow.getByRole("button", { name: "Undang kembali" }).click();
    const output = page.getByLabel("Tautan undangan aman");
    await expect(output).toBeVisible();
    link = ((await output.textContent()) ?? "").trim();
    await page.getByRole("button", { name: "Batal", exact: true }).click();
  } finally {
    await leaveInvitationOwnerScreen(page);
  }
  return link;
}

async function redeemInvitation(
  page: Page,
  invitation: string,
  secret: string,
  lockedPlaintext: string[],
): Promise<void> {
  await openInvitationLink(page, invitation);
  for (const value of lockedPlaintext) await expect(page.getByText(value, { exact: true })).toHaveCount(0);
  const passphraseInput = page.getByRole("textbox", { name: "Passphrase Brankas", exact: true });
  const acceptInvitation = page.getByRole("button", { name: "Terima undangan" });
  const workspaceState = await Promise.race([
    passphraseInput
      .waitFor({ state: "visible", timeout: 30_000 })
      .then(() => "locked" as const)
      .catch(() => null),
    acceptInvitation
      .waitFor({ state: "visible", timeout: 30_000 })
      .then(() => "unlocked" as const)
      .catch(() => null),
  ]);
  if (workspaceState === null) throw new Error("Invitation redemption did not reach a locked or unlocked state.");
  if (workspaceState === "locked") await unlockVault(page, secret);
  await expect(
    page.getByRole("alert").filter({ hasText: /undangan tidak dapat digunakan|invitation cannot be used/i }),
  ).toHaveCount(0);
  await expect(acceptInvitation).toBeVisible({ timeout: 30_000 });
  const redemptionResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/secure-share-links",
  );
  await page.getByRole("button", { name: "Terima undangan" }).click();
  expect((await redemptionResponse).status()).toBe(204);
  await expect.poll(() => safePagePath(page), { timeout: 30_000 }).toBe("/vaults");
  await expect(page.getByRole("heading", { name: "Brankas Anda terkunci" })).toBeVisible({ timeout: 30_000 });
  for (const value of lockedPlaintext) await expect(page.getByText(value, { exact: true })).toHaveCount(0);
  await unlockVault(page, secret);
  await expect(
    page.getByRole("button", {
      name: "Salin OTP untuk manual-user, E2E Manual",
    }),
  ).toBeVisible();
}

async function expectInvitationInvalidated(page: Page, invitation: string, secret: string): Promise<void> {
  await openInvitationLink(page, invitation);
  await page.getByRole("textbox", { name: "Passphrase Brankas", exact: true }).fill(secret);
  await page.getByRole("button", { name: "Buka Brankas" }).click();
  await expectCurrentInvitationInvalidated(page);
}

async function safePagePath(page: Page): Promise<string> {
  try {
    return await page.evaluate(() => `${window.location.pathname}${window.location.search}`);
  } catch {
    return "";
  }
}

async function isPageFragmentCleared(page: Page): Promise<boolean> {
  try {
    return await page.evaluate(() => window.location.hash === "");
  } catch {
    return false;
  }
}

async function leaveInvitationOwnerScreen(page: Page): Promise<void> {
  try {
    await page.goto("/vaults", { waitUntil: "domcontentloaded", timeout: 30_000 });
  } catch {
    await page.evaluate(() => document.body.replaceChildren()).catch(() => undefined);
    throw new Error("Could not leave the Shared Vault invitation screen.");
  }
}

async function openInvitationLink(
  page: Page,
  invitation: string,
  options?: Parameters<Page["goto"]>[1],
): Promise<void> {
  try {
    await page.goto(invitation, options);
    await expect.poll(() => isPageFragmentCleared(page), { timeout: 10_000 }).toBe(true);
  } catch {
    await clearInvitationFragment(page);
    throw new Error("Could not safely open the synthetic invitation link.");
  }
}

async function clearInvitationFragment(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      if (window.location.hash)
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    })
    .catch(() => undefined);
}

async function expectCurrentInvitationInvalidated(page: Page): Promise<void> {
  const acceptInvitation = page.getByRole("button", { name: "Terima undangan" });
  await expect(acceptInvitation).toBeVisible({ timeout: 30_000 });
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" && new URL(response.url()).pathname === "/api/v1/secure-share-links",
  );
  await acceptInvitation.click();
  expect((await responsePromise).status()).toBe(404);
  await expect(
    page.getByRole("alert").filter({ hasText: /undangan tidak dapat digunakan|invitation cannot be used/i }),
  ).toBeVisible();
}

async function verifyContextualHelp(
  page: Page,
  triggerName: string,
  title: string,
  expectedGuidance: string,
): Promise<void> {
  const trigger = page.getByRole("button", { name: triggerName });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog").last();
  await expect(dialog.getByRole("heading", { name: title })).toBeVisible();
  await expect(dialog).toContainText(expectedGuidance);
  expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
}

function scenarioAlias(
  browserName: string,
  scenario: (typeof E2E_BROWSER_SCENARIOS)[number],
  role: (typeof E2E_BROWSER_ROLES)[number] = "owner",
): string {
  return e2eUserAlias(browserName, scenario, role);
}

async function authenticate(context: BrowserContext, alias: string): Promise<void> {
  await context.addCookies([
    {
      name: "rhsia-e2e-session",
      value: alias,
      url: baseUrl,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

async function initializePersonalVault(page: Page, name: string, secret: string): Promise<void> {
  await page.getByLabel("Nama Brankas").fill(name);
  const customSecretChoice = page.getByRole("radio", { name: "Buat sendiri" });
  await expect
    .poll(
      async () => {
        if ((await customSecretChoice.getAttribute("aria-checked")) === "true") return "true";
        await customSecretChoice.click({ timeout: 2_000 });
        return customSecretChoice.getAttribute("aria-checked");
      },
      { timeout: 15_000 },
    )
    .toBe("true");
  await page.getByRole("textbox", { name: "Passphrase Brankas Anda" }).fill(secret);
  await page.getByRole("textbox", { name: "Masukkan kembali Passphrase Brankas" }).fill(secret);
  await page.getByLabel(/Saya memahami/).click();
  await page.getByRole("button", { name: "Amankan Brankas Pribadi" }).click();
}

async function unlockVault(page: Page, secret: string, locale: "id" | "en" = "id"): Promise<void> {
  const input = page.getByRole("textbox", {
    name: locale === "en" ? "Vault Passphrase" : "Passphrase Brankas",
    exact: true,
  });
  await expect(input).toBeVisible();
  // The server-rendered input can appear before React handles it; wait for a controlled state change.
  const revealPassphrase = input.locator("..").getByRole("button");
  await expect
    .poll(
      async () => {
        if ((await input.getAttribute("type")) === "text") return "text";
        await revealPassphrase.click({ timeout: 2_000 });
        return input.getAttribute("type");
      },
      { timeout: 30_000 },
    )
    .toBe("text");
  await revealPassphrase.click();
  await expect(input).toHaveAttribute("type", "password");
  await input.fill(secret);
  await expect(input).toHaveValue(secret);
  await page.getByRole("button", { name: locale === "en" ? "Unlock Vault" : "Buka Brankas" }).click();
  await expectVaultLockAction(page, locale);
}

async function installMockClipboard(
  target: Pick<Page, "addInitScript"> | Pick<BrowserContext, "addInitScript">,
): Promise<void> {
  await target.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          (window as typeof window & { __RHSIA_E2E_CLIPBOARD__?: string }).__RHSIA_E2E_CLIPBOARD__ = value;
        },
        readText: async () =>
          (window as typeof window & { __RHSIA_E2E_CLIPBOARD__?: string }).__RHSIA_E2E_CLIPBOARD__ ?? "",
      },
    });
  });
}

async function installMockPasskey(page: Page, browserName: string): Promise<void> {
  const credentialBytes = [...new TextEncoder().encode(browserName)];
  await page.addInitScript(
    ({ credentialBytes: configuredCredentialBytes }) => {
      const rawCredentialId = Uint8Array.from(configuredCredentialBytes);
      const credentialId = btoa(String.fromCharCode(...rawCredentialId))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/g, "");
      const prfOutput = Uint8Array.from({ length: 32 }, (_, index) => index + 101);
      class FakeAttestationResponse {
        attestationObject = Uint8Array.of(1, 2, 3).buffer;
        clientDataJSON = Uint8Array.of(4, 5, 6).buffer;
        getTransports() {
          return ["internal"] as AuthenticatorTransport[];
        }
      }
      class FakeAssertionResponse {
        authenticatorData = Uint8Array.of(7, 8, 9).buffer;
        clientDataJSON = Uint8Array.of(10, 11, 12).buffer;
        signature = Uint8Array.of(13, 14, 15).buffer;
        userHandle = null;
      }
      class FakePublicKeyCredential {
        id = credentialId;
        rawId = rawCredentialId.slice().buffer;
        type = "public-key";
        constructor(readonly response: FakeAttestationResponse | FakeAssertionResponse) {}
        getClientExtensionResults() {
          return {
            browserE2eTest: true,
            prf: {
              enabled: true,
              results: { first: prfOutput.slice().buffer },
            },
          };
        }
      }
      Object.defineProperty(window, "AuthenticatorAttestationResponse", {
        configurable: true,
        value: FakeAttestationResponse,
      });
      Object.defineProperty(window, "AuthenticatorAssertionResponse", {
        configurable: true,
        value: FakeAssertionResponse,
      });
      Object.defineProperty(window, "PublicKeyCredential", {
        configurable: true,
        value: FakePublicKeyCredential,
      });
      Object.defineProperty(navigator, "credentials", {
        configurable: true,
        value: {
          create: async () => new FakePublicKeyCredential(new FakeAttestationResponse()),
          get: async () => new FakePublicKeyCredential(new FakeAssertionResponse()),
        },
      });
    },
    { credentialBytes },
  );
}

function observeSensitiveSurfaces(page: Page): {
  requests: string[];
  responses: string[];
  logs: string[];
} {
  const result = {
    requests: [] as string[],
    responses: [] as string[],
    logs: [] as string[],
  };
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/"))
      result.requests.push(`${request.method()} ${request.url()} ${request.postData() ?? ""}`);
  });
  page.on("response", async (response: Response) => {
    if (!response.url().includes("/api/v1/")) return;
    try {
      result.responses.push(`${response.status()} ${response.url()} ${await response.text()}`);
    } catch {
      /* Navigation may dispose a response body. */
    }
  });
  page.on("console", (message) => result.logs.push(message.text()));
  page.on("pageerror", (error) => result.logs.push(error.message));
  return result;
}

async function assertNoSensitiveLeak(
  page: Page,
  observed: { requests: string[]; responses: string[]; logs: string[] },
  sensitive: string[],
): Promise<void> {
  const surfaces = [
    observed.requests.join("\n"),
    observed.responses.join("\n"),
    observed.logs.join("\n"),
    await persistentBrowserText(page),
    await queryStateText(page),
  ];
  for (const value of sensitive) {
    expect(value.length).toBeGreaterThan(0);
    for (const surface of surfaces) expect(surface.includes(value)).toBe(false);
  }
}

async function persistentBrowserText(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const values: unknown[] = [
      ...Object.keys(localStorage).map((key) => [key, localStorage.getItem(key)]),
      ...Object.keys(sessionStorage).map((key) => [key, sessionStorage.getItem(key)]),
    ];
    if ("databases" in indexedDB) {
      for (const database of await indexedDB.databases()) {
        if (!database.name) continue;
        values.push(await readIndexedDatabase(database.name));
      }
    }
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) values.push([request.url, await (await cache.match(request))?.text()]);
    }
    return JSON.stringify(values);

    function readIndexedDatabase(name: string): Promise<unknown> {
      return new Promise((resolveDatabase, rejectDatabase) => {
        const request = indexedDB.open(name);
        request.onerror = () => rejectDatabase(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const stores = [...database.objectStoreNames];
          if (!stores.length) {
            database.close();
            resolveDatabase([name, []]);
            return;
          }
          const transaction = database.transaction(stores, "readonly");
          const result: unknown[] = [];
          for (const storeName of stores) {
            const all = transaction.objectStore(storeName).getAll();
            all.onsuccess = () => result.push([storeName, all.result]);
          }
          transaction.oncomplete = () => {
            database.close();
            resolveDatabase([name, result]);
          };
          transaction.onerror = () => {
            database.close();
            rejectDatabase(transaction.error);
          };
        };
      });
    }
  });
}

async function persistedApplicationRecordCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    if (!("databases" in indexedDB)) return 0;
    let count = 0;
    for (const databaseInfo of await indexedDB.databases()) {
      if (databaseInfo.name !== "rhasia-scret-offline-vault") continue;
      count += await new Promise<number>((resolveCount, rejectCount) => {
        const request = indexedDB.open(databaseInfo.name as string);
        request.onerror = () => rejectCount(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const stores = [...database.objectStoreNames];
          if (!stores.length) {
            database.close();
            resolveCount(0);
            return;
          }
          const transaction = database.transaction(stores, "readonly");
          let records = 0;
          for (const store of stores) {
            const counter = transaction.objectStore(store).count();
            counter.onsuccess = () => {
              records += counter.result;
            };
          }
          transaction.oncomplete = () => {
            database.close();
            resolveCount(records);
          };
          transaction.onerror = () => {
            database.close();
            rejectCount(transaction.error);
          };
        };
      });
    }
    return count;
  });
}

async function queryState(page: Page): Promise<QueryStateSnapshot> {
  const state = await page.evaluate(() => window.__RHSIA_E2E_QUERY_STATE__?.() ?? null);
  if (!state) throw new Error("Query state inspection is unavailable.");
  return state;
}

async function passkeyRecoveryStatusQuery(page: Page): Promise<QueryStateSnapshot["queries"][number] | null> {
  const state = await queryState(page);
  return state.queries.find(({ key }) => key[0] === "identity" && key[1] === "passkey-recovery-status") ?? null;
}

async function queryStateText(page: Page): Promise<string> {
  return JSON.stringify(await queryState(page));
}

async function expectWorkspaceInspection(
  page: Page,
  expected: { workspacePresent: boolean; lastClearedAllZero: boolean | null },
): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const inspect = (
          window as typeof window & {
            __RHSIA_E2E_WORKSPACE_STATE__?: () => unknown;
          }
        ).__RHSIA_E2E_WORKSPACE_STATE__;
        return inspect?.();
      }),
    )
    .toMatchObject(expected);
}

async function activeWorkspaceKeyMaterialCount(page: Page): Promise<number> {
  return page.evaluate(() => {
    const inspect = (
      window as typeof window & {
        __RHSIA_E2E_WORKSPACE_STATE__?: () => unknown;
      }
    ).__RHSIA_E2E_WORKSPACE_STATE__;
    const state = inspect?.() as { activeKeyMaterialCount?: unknown } | undefined;
    return typeof state?.activeKeyMaterialCount === "number" ? state.activeKeyMaterialCount : 0;
  });
}
