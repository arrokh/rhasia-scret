import { Cloud, Laptop } from "lucide-react";

/** The two vault entry points, shared by the header and the hero so both offer them in the same order, with the same labels and icons. The class styles the hero buttons; the header shows them as compact ghost actions. */
export const landingVaultChoices = [
  { href: "/local?from=landing", Icon: Laptop, labelKey: "localVault", buttonClassName: undefined },
  {
    href: "/sign-in",
    Icon: Cloud,
    labelKey: "hostedVault",
    buttonClassName: "bg-[#1b252c] text-card hover:bg-[#2b3a44] active:bg-[#11181d]",
  },
] as const;
