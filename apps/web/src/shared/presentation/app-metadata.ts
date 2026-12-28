import type { Metadata, Viewport } from "next";

const appleTouchIconSizes = [
  16, 20, 29, 32, 40, 50, 57, 58, 60, 64, 72, 76, 80, 87, 100, 114, 120, 128, 144, 152, 167, 180, 192, 256, 512, 1024,
];

// Document metadata shared by both root layouts: the request-rendered app and the prerendered landing variants.
export function createAppMetadata(description: string): Metadata {
  return {
    title: "rhasia-scret",
    description,
    applicationName: "rhasia-scret",
    manifest: "/manifest.webmanifest",
    appleWebApp: {
      capable: true,
      statusBarStyle: "default",
      title: "rhasia-scret",
    },
    icons: {
      icon: [
        { url: "/assets/favicon.ico", sizes: "any", type: "image/x-icon" },
        { url: "/pwa/android/launchericon-48x48.png", sizes: "48x48", type: "image/png" },
        { url: "/pwa/android/launchericon-96x96.png", sizes: "96x96", type: "image/png" },
        { url: "/pwa/android/launchericon-192x192.png", sizes: "192x192", type: "image/png" },
        { url: "/assets/icon.png", sizes: "512x512", type: "image/png" },
      ],
      apple: appleTouchIconSizes.map((size) => ({
        url: `/pwa/ios/${size}.png`,
        sizes: `${size}x${size}`,
        type: "image/png",
      })),
    },
    other: {
      "msapplication-config": "/pwa/browserconfig.xml",
      "msapplication-TileColor": "#E5A72E",
    },
  };
}

export const appViewport: Viewport = {
  themeColor: "#F8F4ED",
};
