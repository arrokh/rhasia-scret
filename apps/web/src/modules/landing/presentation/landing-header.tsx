"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, Cloud, Laptop } from "lucide-react";
import { FaGithub } from "react-icons/fa";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LocaleSwitcher } from "@/i18n/locale-switcher";
import type { LandingSceneStep } from "./landing-flow.config";
import styles from "./landing-header.module.css";

type LandingHeaderProps = {
  githubLabel: string;
  sceneStep: LandingSceneStep;
};

const hostedVaultButtonClass = "bg-[#1b252c] text-card hover:bg-[#2b3a44] active:bg-[#11181d]";

export function LandingHeader({ githubLabel, sceneStep }: LandingHeaderProps) {
  const headerRef = useRef<HTMLElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuStep, setMenuStep] = useState(sceneStep);
  // Close the menu whenever the intro step changes; adjusting state during render avoids an extra effect pass.
  if (menuStep !== sceneStep) {
    setMenuStep(sceneStep);
    setMenuOpen(false);
  }
  const t = useTranslations("Home.landing.navigation");
  const landingT = useTranslations("Home.landing");

  useLayoutEffect(() => {
    const header = headerRef.current;
    const page = header?.closest("main");
    if (!header || !page) return;
    const measureHeader = () =>
      page.style.setProperty("--landing-header-height", `${header.getBoundingClientRect().height}px`);
    measureHeader();
    const observer = new ResizeObserver(measureHeader);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  return (
    <header
      ref={headerRef}
      data-landing-header
      data-landing-input-exempt
      data-testid="landing-sticky-header"
      className={styles.header}
    >
      <nav aria-label={t("label")} className={`landing-shell ${styles.navigation}`}>
        <Link href="/" className={styles.brand}>
          <span className="text-foreground">rhasia-</span>
          <span className="text-primary">scret</span>
        </Link>
        <div className={styles.actions}>
          <div className={styles.wideCtas}>
            <Button asChild>
              <Link href="/local?from=landing">
                <Laptop aria-hidden="true" />
                {landingT("localVault")}
              </Link>
            </Button>
            <Button asChild className={hostedVaultButtonClass}>
              <Link href="/sign-in">
                <Cloud aria-hidden="true" />
                {landingT("hostedVault")}
              </Link>
            </Button>
          </div>
          <div className={styles.narrowCta}>
            <DropdownMenu modal={false} open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger asChild>
                <Button type="button" className="gap-1 px-3">
                  {t("start")}
                  <ChevronDown className="size-4" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                collisionPadding={8}
                data-landing-input-exempt
                aria-label={t("startMenu")}
                className="w-auto min-w-56 rounded-md border-border bg-popover p-2 shadow-card"
              >
                <DropdownMenuItem asChild className="min-h-11 px-3 text-sm font-bold">
                  <Link href="/local?from=landing">
                    <Laptop aria-hidden="true" />
                    {landingT("localVault")}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="min-h-11 px-3 text-sm font-bold">
                  <Link href="/sign-in">
                    <Cloud aria-hidden="true" />
                    {landingT("hostedVault")}
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Button asChild variant="ghost" size="icon">
            <a
              href="https://github.com/arrokh/rhasia-scret"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={githubLabel}
              title={githubLabel}
            >
              <FaGithub aria-hidden="true" />
            </a>
          </Button>
          <div className={styles.locale}>
            <LocaleSwitcher compactAtNarrow />
          </div>
        </div>
      </nav>
    </header>
  );
}
