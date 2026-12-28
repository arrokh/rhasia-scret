"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { StatusBanner } from "@/shared/presentation/app-ui";

export function ReadOnlyWorkspaceNotice() {
  const t = useTranslations("AuthenticatorAccount.workspace");
  return (
    <div className="grid gap-4 p-5 sm:p-6">
      <StatusBanner tone="offline">{t("readOnly")}</StatusBanner>
      <Button variant="outline" asChild>
        <Link href="/vaults">{t("backReadOnly")}</Link>
      </Button>
    </div>
  );
}
