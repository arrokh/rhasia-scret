"use client";

import { usePathname } from "next/navigation";
import { publicPathname } from "./config";

/** Use instead of `usePathname` when the render depends on the route, because prerendered locale variants render under an internal path. */
export function usePublicPathname(): string {
  return publicPathname(usePathname());
}
