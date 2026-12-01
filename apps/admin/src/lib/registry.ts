import type { RenderFn } from "../env";
import { REGISTRY, type RegistryEntry } from "./registry.generated";

/**
 * Templates bundled into the Admin Worker (Architecture 9.5 step 4).
 * The list is GENERATED from the templates/ folders: add a template folder, then run `npm run registry`.
 */
export type { RegistryEntry };

export const listRegistry = (): readonly RegistryEntry[] => REGISTRY;

export function lookupRender(slug: string, version: string): RenderFn | null {
  return REGISTRY.find((e) => e.slug === slug && e.version === version)?.render ?? null;
}
