"use client";

import dynamic from "next/dynamic";
import { Component, type ComponentProps, type ReactNode } from "react";
// The lazy screen renders inside device iframes, and each iframe copies the stylesheets that are in
// document.head when it is prepared. Loading the screen's stylesheet with the page, not with the lazy
// chunk, guarantees the iframe copy includes it.
import "./landing-hosted-vault-screen.module.css";

const LandingHostedVaultScreen = dynamic(
  () => import("./landing-hosted-vault-screen").then((module) => module.LandingHostedVaultScreen),
  { ssr: false },
);

type LandingScreenErrorBoundaryState = { hasError: boolean };

class LandingScreenErrorBoundary extends Component<
  Readonly<{ children: ReactNode; fallback: ReactNode }>,
  LandingScreenErrorBoundaryState
> {
  state: LandingScreenErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): LandingScreenErrorBoundaryState {
    return { hasError: true };
  }

  render(): ReactNode {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

export function DecorativeLandingHostedVaultScreen(props: ComponentProps<typeof LandingHostedVaultScreen>) {
  return (
    <LandingScreenErrorBoundary fallback={null}>
      <LandingHostedVaultScreen {...props} />
    </LandingScreenErrorBoundary>
  );
}
