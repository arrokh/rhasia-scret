import type { LandingDeviceKind } from "./landing-flow.config";
import styles from "./landing-phone-screen.module.css";

const PHONE_SCREEN_STYLESHEET_WARMUP_MS = 320;

export type DeviceScreenDimensions = Readonly<{
  kind: LandingDeviceKind;
  viewportWidth: number;
  viewportHeight: number;
}>;

export function createDeviceScreenFrame(device: DeviceScreenDimensions) {
  const frame = document.createElement("iframe");
  frame.className = styles.phoneScreenFrame;
  frame.setAttribute("data-slot", "landing-phone-screen");
  frame.dataset.deviceKind = device.kind;
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.width = `${device.viewportWidth}px`;
  frame.style.height = `${device.viewportHeight}px`;
  return frame;
}

export function createDeviceScreenHost(device: DeviceScreenDimensions) {
  const host = document.createElement("div");
  host.className = styles.phoneScreenFrame;
  host.setAttribute("data-slot", "landing-phone-screen");
  host.dataset.deviceKind = device.kind;
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  host.style.width = `${device.viewportWidth}px`;
  host.style.height = `${device.viewportHeight}px`;
  return host;
}

export async function prepareDeviceScreenFrame(
  screenFrame: HTMLIFrameElement,
  device: Pick<DeviceScreenDimensions, "viewportWidth" | "viewportHeight">,
  onStylesheetError: () => void,
): Promise<HTMLElement | null> {
  const frameDocument = screenFrame.contentDocument;
  if (!frameDocument) return null;

  frameDocument.documentElement.lang = document.documentElement.lang;
  frameDocument.documentElement.className = document.documentElement.className;
  frameDocument.body.className = document.body.className;
  frameDocument.body.style.width = `${device.viewportWidth}px`;
  frameDocument.body.style.height = `${device.viewportHeight}px`;
  frameDocument.body.style.margin = "0";
  frameDocument.body.style.overflow = "hidden";

  const stylesheetLoads: Promise<void>[] = [];
  for (const stylesheet of document.head.querySelectorAll('style, link[rel="stylesheet"]')) {
    const clone = stylesheet.cloneNode(true);
    if (stylesheet instanceof HTMLLinkElement) {
      stylesheetLoads.push(
        new Promise((resolve) => {
          clone.addEventListener("load", () => resolve(), { once: true });
          clone.addEventListener(
            "error",
            () => {
              onStylesheetError();
              resolve();
            },
            { once: true },
          );
        }),
      );
    }
    frameDocument.head.append(clone);
  }

  let timeoutId: number | undefined;
  await Promise.race([
    Promise.all(stylesheetLoads),
    new Promise<void>((resolve) => {
      timeoutId = window.setTimeout(resolve, PHONE_SCREEN_STYLESHEET_WARMUP_MS);
    }),
  ]);
  if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  return frameDocument.body;
}
