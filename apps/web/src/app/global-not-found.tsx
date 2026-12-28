import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NotFoundPage } from "@/shared/presentation/not-found-page";
import RootLayout, { generateMetadata as generateAppMetadata } from "./(app)/layout";

export { viewport } from "./(app)/layout";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Common.notFound");
  return { ...(await generateAppMetadata()), title: t("title") };
}

// Several root layouts (ADR-0067) leave no layout around unmatched URLs; render them in the application root instead.
export default function GlobalNotFound() {
  return (
    <RootLayout>
      <NotFoundPage />
    </RootLayout>
  );
}
