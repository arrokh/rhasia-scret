import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { AppPage, PageHeader, SURFACE_CARD_CONTENT_PADDING_CLASS, SurfaceCard } from "@/shared/presentation/app-ui";

export async function NotFoundPage() {
  const t = await getTranslations("Common.notFound");

  return (
    <AppPage centered>
      <SurfaceCard className="w-full max-w-md">
        <div className={SURFACE_CARD_CONTENT_PADDING_CLASS}>
          <PageHeader eyebrow="404" title={t("title")} description={t("description")} />
          <Button asChild className="w-full">
            <Link href="/">{t("home")}</Link>
          </Button>
        </div>
      </SurfaceCard>
    </AppPage>
  );
}
