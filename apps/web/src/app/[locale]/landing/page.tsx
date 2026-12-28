import { resolveStaticLocale } from "@/i18n/static-locale";
import { LandingExperience } from "@/modules/landing";

export default async function LandingPage({ params }: Readonly<{ params: Promise<{ locale: string }> }>) {
  await resolveStaticLocale(params);
  return <LandingExperience />;
}
