import { render as refTest } from "../../../../templates/ref-test/render";
import type { RenderFn } from "../env";

/**
 * Templates bundled into the Admin Worker (Architecture 9.5 step 4).
 * To add a template: import its render function here and add one line to RENDERERS.
 * Key = "<slug>@<version>".
 */
const RENDERERS: Record<string, RenderFn> = {
  "ref-test@1.0.0": refTest,
};

export function lookupRender(slug: string, version: string): RenderFn | null {
  return Object.prototype.hasOwnProperty.call(RENDERERS, `${slug}@${version}`) ? (RENDERERS[`${slug}@${version}`] ?? null) : null;
}
