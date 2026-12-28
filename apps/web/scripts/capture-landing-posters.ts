/**
 * Manual script: renders the landing page's static 3D derivatives. It does not run in CI.
 *
 * Run it against a local production build (`next build && next start -p <port>`):
 *   pnpm exec tsx scripts/capture-landing-posters.ts --base-url http://127.0.0.1:3321   (from apps/web)
 *
 * Outputs (committed):
 *   public/models/landing/v1/phone-poster.webp        iPhone body and shadow, transparent, top camera
 *   public/models/landing/v1/showcase-compact.webp    four showcase devices, expand pose, portrait
 *   public/models/landing/v1/showcase-wide.webp       four showcase devices, expand pose, landscape
 *   src/modules/landing/presentation/landing-poster-layout.json
 *
 * The model folder is immutable (`Cache-Control: immutable`). When the output changes, write it to a new
 * versioned folder and update the paths in `landing-flow.config.json` and `landing-poster-layout.json`.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { chromium, type Page } from "@playwright/test";

const GPU_ARGS = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"];
const MODEL_FOLDER = "public/models/landing/v1";
const MODEL_URL_FOLDER = "/models/landing/v1";
const LAYOUT_PATH = "src/modules/landing/presentation/landing-poster-layout.json";
const PHONE_BUDGET_BYTES = 60 * 1024;
const SHOWCASE_BUDGET_BYTES = 120 * 1024;
const ALPHA_CROP_THRESHOLD = 3;
const CROP_PADDING_PX = 2;
/** Captured at this viewport height the poster body is about 930px tall, then scaled down to the target below. */
const PHONE_CAPTURE_VIEWPORT = { width: 800, height: 1500 };
const PHONE_TARGET_BODY_HEIGHT_PX = 1040;
const SHOWCASE_CAPTURES = {
  compact: { viewport: { width: 780, height: 1688 }, scale: 1 },
  wide: { viewport: { width: 1440, height: 900 }, scale: 1 },
} as const;

type Rect = Readonly<{ left: number; top: number; width: number; height: number }>;
type EncodedImage = Readonly<{ bytes: Buffer; width: number; height: number; quality: number; scale: number }>;

const baseUrl = readOption("--base-url") ?? "http://127.0.0.1:3000";
const appRoot = process.cwd();

async function main() {
  const browser = await chromium.launch({ args: GPU_ARGS });
  try {
    const phone = await capturePhone(browser);
    const showcase = {
      compact: await captureShowcase(browser, "compact"),
      wide: await captureShowcase(browser, "wide"),
    };
    await writeImage(`${MODEL_FOLDER}/phone-poster.webp`, phone.image.bytes);
    await writeImage(`${MODEL_FOLDER}/showcase-compact.webp`, showcase.compact.bytes);
    await writeImage(`${MODEL_FOLDER}/showcase-wide.webp`, showcase.wide.bytes);
    const layout = {
      phone: {
        src: `${MODEL_URL_FOLDER}/phone-poster.webp`,
        width: phone.image.width,
        height: phone.image.height,
        body: phone.body,
        screen: phone.screen,
        bodyHeightRatio: phone.bodyHeightRatio,
        bodyAspect: phone.bodyAspect,
      },
      showcase: {
        compact: {
          src: `${MODEL_URL_FOLDER}/showcase-compact.webp`,
          width: showcase.compact.width,
          height: showcase.compact.height,
        },
        wide: {
          src: `${MODEL_URL_FOLDER}/showcase-wide.webp`,
          width: showcase.wide.width,
          height: showcase.wide.height,
        },
      },
    };
    await writeFile(resolve(appRoot, LAYOUT_PATH), `${JSON.stringify(layout, null, 2)}\n`);
    console.log(
      JSON.stringify(
        {
          phonePosterKB: kb(phone.image.bytes),
          showcaseCompactKB: kb(showcase.compact.bytes),
          showcaseWideKB: kb(showcase.wide.bytes),
          phoneQuality: phone.image.quality,
          layout,
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
}

type Browser = Awaited<ReturnType<typeof chromium.launch>>;

async function capturePhone(browser: Browser) {
  const page = await openPage(browser, { viewport: PHONE_CAPTURE_VIEWPORT, deviceScaleFactor: 1 });
  await page.goto(`${baseUrl}/landing`);
  await page.waitForFunction(
    () => {
      const body = document.querySelector("[data-landing-phone-body-bounds]");
      const screen = document.querySelector('iframe[data-slot="landing-phone-screen"][data-device-kind="phone"]');
      return Boolean(body && screen && body.getBoundingClientRect().height > 10);
    },
    undefined,
    { timeout: 60_000 },
  );
  await page.waitForTimeout(1_000);

  const geometry = await page.evaluate(() => {
    const rect = (element: Element) => {
      const bounds = element.getBoundingClientRect();
      return { left: bounds.left, top: bounds.top, width: bounds.width, height: bounds.height };
    };
    const body = document.querySelector("[data-landing-phone-body-bounds]");
    const screen = document.querySelector('iframe[data-slot="landing-phone-screen"][data-device-kind="phone"]');
    const scene = document.querySelector('[data-layout="scene"]');
    if (!body || !screen || !scene) throw new Error("The 3D phone scene is not ready.");
    return { body: rect(body), screen: rect(screen), scene: rect(scene) };
  });

  await keepOnlyLayer(page, "[data-landing-primary-phone]");
  await page.addStyleTag({
    content: `[data-landing-primary-phone] [data-landing-phone-canvas-host] > :not(canvas):not([data-landing-phone-body-bounds]) { display: none !important; }`,
  });
  const screenshot = await page.screenshot({ omitBackground: true, type: "png" });
  await page.close();

  const crop = await findAlphaBounds(browser, screenshot, geometry.body);
  const scale = PHONE_TARGET_BODY_HEIGHT_PX / geometry.body.height;
  const image = await encodeWebp(browser, screenshot, crop, scale, PHONE_BUDGET_BYTES);
  const body = {
    left: (geometry.body.left - crop.left) / crop.width,
    top: (geometry.body.top - crop.top) / crop.height,
    width: geometry.body.width / crop.width,
    height: geometry.body.height / crop.height,
  };
  const screen = {
    left: (geometry.screen.left - geometry.body.left) / geometry.body.width,
    top: (geometry.screen.top - geometry.body.top) / geometry.body.height,
    width: geometry.screen.width / geometry.body.width,
    height: geometry.screen.height / geometry.body.height,
  };
  return {
    image,
    body: roundRect(body),
    screen: roundRect(screen),
    bodyHeightRatio: round(geometry.body.height / geometry.scene.height, 5),
    bodyAspect: round(geometry.body.width / geometry.body.height, 5),
  };
}

async function captureShowcase(browser: Browser, variant: keyof typeof SHOWCASE_CAPTURES) {
  const { viewport, scale } = SHOWCASE_CAPTURES[variant];
  const page = await openPage(browser, { viewport, deviceScaleFactor: 1 });
  await page.goto(`${baseUrl}/landing`);
  const scene = page.locator("[data-landing-desktop-scene]:visible");
  await scene.waitFor();
  await page.waitForFunction(
    () => document.querySelector("[data-landing-desktop-scene]")?.getAttribute("data-input-ready") === "true",
  );
  await page.keyboard.press("PageDown");
  await waitForStep(page, "unlocked");
  await page.keyboard.press("PageDown");
  await waitForStep(page, "devices");
  await page.waitForTimeout(3_000);

  // Abstract, text-free screens: keep the screen surfaces and drop every glyph and icon.
  await page.addStyleTag({
    content:
      '[data-landing-device-showcase] [data-slot="landing-phone-screen"] *:not(#text-free):not(#text-free-too) { transition: none !important; color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }' +
      '[data-landing-device-showcase] [data-slot="landing-phone-screen"] svg:not(#text-free) { visibility: hidden !important; }',
  });
  await keepOnlyLayer(page, "[data-landing-device-showcase]");
  await page.waitForTimeout(500);
  const screenshot = await page.screenshot({ omitBackground: true, type: "png" });
  await page.close();

  const full: Rect = { left: 0, top: 0, width: viewport.width, height: viewport.height };
  return encodeWebp(browser, screenshot, full, scale, SHOWCASE_BUDGET_BYTES);
}

/** tsx wraps named functions in a `__name` helper that does not exist inside the browser page. */
async function openPage(browser: Browser, options?: Parameters<Browser["newPage"]>[0]) {
  const page = await browser.newPage(options);
  await page.addInitScript("globalThis.__name = (target) => target;");
  return page;
}

async function waitForStep(page: Page, step: string) {
  await page.waitForFunction(
    (expected) => document.querySelector("[data-landing-desktop-scene]")?.getAttribute("data-scene-step") === expected,
    step,
    { timeout: 30_000 },
  );
}

/**
 * Keeps one top-level layer of the landing page and makes the page itself transparent. The layers are
 * addressed through a marker on the landing `<main>`: the device screens contain their own `<main>` elements.
 */
async function keepOnlyLayer(page: Page, layerSelector: string) {
  await page.evaluate((selector) => {
    const root = document.querySelector(selector)?.parentElement;
    if (!root) throw new Error("The landing layer is missing.");
    root.setAttribute("data-capture-root", "");
  }, layerSelector);
  await page.addStyleTag({
    content: `html, body, [data-capture-root] { background: transparent !important; }
[data-capture-root] > :not(${layerSelector}) { display: none !important; }`,
  });
  await page.evaluate(() => document.fonts.ready);
}

/** Bounds of every pixel that is not (almost) transparent, joined with the body rectangle. */
async function findAlphaBounds(browser: Browser, png: Buffer, body: Rect): Promise<Rect> {
  const page = await openPage(browser);
  try {
    const bounds = await page.evaluate(
      async ({ data, threshold }) => {
        const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("2D canvas is unavailable.");
        context.drawImage(image, 0, 0);
        const { data: pixels, width, height } = context.getImageData(0, 0, image.width, image.height);
        let minX = width;
        let minY = height;
        let maxX = -1;
        let maxY = -1;
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            if ((pixels[(y * width + x) * 4 + 3] ?? 0) < threshold) continue;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
          }
        }
        return { minX, minY, maxX, maxY, width, height };
      },
      { data: png.toString("base64"), threshold: ALPHA_CROP_THRESHOLD },
    );
    const left = Math.max(0, Math.min(bounds.minX, Math.floor(body.left)) - CROP_PADDING_PX);
    const top = Math.max(0, Math.min(bounds.minY, Math.floor(body.top)) - CROP_PADDING_PX);
    const right = Math.min(
      bounds.width,
      Math.max(bounds.maxX + 1, Math.ceil(body.left + body.width)) + CROP_PADDING_PX,
    );
    const bottom = Math.min(
      bounds.height,
      Math.max(bounds.maxY + 1, Math.ceil(body.top + body.height)) + CROP_PADDING_PX,
    );
    return { left, top, width: right - left, height: bottom - top };
  } finally {
    await page.close();
  }
}

/** Crops, scales and encodes in the browser: the highest quality that fits the byte budget wins. */
async function encodeWebp(browser: Browser, png: Buffer, crop: Rect, startScale: number, budget: number) {
  const page = await openPage(browser);
  try {
    let scale = startScale;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      for (const quality of [0.92, 0.88, 0.84, 0.8, 0.76, 0.72, 0.68, 0.64, 0.6, 0.55, 0.5]) {
        const encoded = await page.evaluate(
          async ({ data, area, factor, level }) => {
            const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
            const width = Math.round(area.width * factor);
            const height = Math.round(area.height * factor);
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("2D canvas is unavailable.");
            context.imageSmoothingQuality = "high";
            context.drawImage(image, area.left, area.top, area.width, area.height, 0, 0, width, height);
            return { url: canvas.toDataURL("image/webp", level), width, height };
          },
          { data: png.toString("base64"), area: crop, factor: scale, level: quality },
        );
        if (!encoded.url.startsWith("data:image/webp")) throw new Error("This Chromium cannot encode WebP.");
        const bytes = Buffer.from(encoded.url.slice(encoded.url.indexOf(",") + 1), "base64");
        if (bytes.length <= budget) {
          return { bytes, width: encoded.width, height: encoded.height, quality, scale } satisfies EncodedImage;
        }
      }
      scale *= 0.9;
    }
    throw new Error(`Could not fit the image in ${budget} bytes.`);
  } finally {
    await page.close();
  }
}

async function writeImage(relativePath: string, bytes: Buffer) {
  const target = resolve(appRoot, relativePath);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, bytes);
}

function readOption(name: string) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function round(value: number, digits = 5) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function roundRect(rect: Rect): Rect {
  return { left: round(rect.left), top: round(rect.top), width: round(rect.width), height: round(rect.height) };
}

function kb(bytes: Buffer) {
  return Math.round((bytes.length / 1024) * 10) / 10;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
