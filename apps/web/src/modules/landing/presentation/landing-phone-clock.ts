"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale } from "next-intl";
import { formattingLocales, resolveLocale } from "@/i18n/config";

export function useLandingPhoneClock() {
  const locale = resolveLocale(useLocale());
  // The server's clock and time zone differ from the visitor's, so the time is first rendered after mount.
  const [now, setNow] = useState<Date | null>(null);
  const formatter = useMemo(
    () =>
      new Intl.DateTimeFormat(formattingLocales[locale], {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    [locale],
  );

  useEffect(() => {
    let timeoutId: number | undefined;
    const tick = () => {
      setNow(new Date());
      timeoutId = window.setTimeout(tick, 60_000 - (Date.now() % 60_000));
    };
    timeoutId = window.setTimeout(tick, 0);
    return () => window.clearTimeout(timeoutId);
  }, []);

  return now ? formatter.format(now) : "";
}
