import { onTestFinished } from "vitest";

/** Native form submission requires a connected DOM, as in a real browser. */
export function createConnectedTestContainer(): HTMLDivElement {
  const container = document.createElement("div");
  document.body.append(container);
  onTestFinished(() => container.remove());
  return container;
}
