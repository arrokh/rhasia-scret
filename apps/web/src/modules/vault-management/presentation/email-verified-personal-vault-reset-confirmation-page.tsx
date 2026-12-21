import { getTranslations } from "next-intl/server";
import { AppPage, PageHeader, SurfaceCard } from "@/shared/presentation/app-ui";
import { EmailVerifiedPersonalVaultResetConfirmation } from "./email-verified-personal-vault-reset-confirmation";

export async function EmailVerifiedPersonalVaultResetConfirmationPage() {
  const t = await getTranslations("VaultManagement.emailVerifiedReset");
  return (
    <AppPage>
      <PageHeader
        backHref="/sign-in"
        backLabel={t("backToSignIn")}
        title={t("confirmPageTitle")}
        description={t("confirmPageDescription")}
      />
      <SurfaceCard className="p-5 sm:p-6" aria-label={t("confirmPageLabel")}>
        <EmailVerifiedPersonalVaultResetConfirmation />
      </SurfaceCard>
    </AppPage>
  );
}
