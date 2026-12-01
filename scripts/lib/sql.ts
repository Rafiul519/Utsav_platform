/** Turns a JS value into a SQL literal for generated .sql files (seed, restore). Strings are quoted, never joined raw. */
export function lit(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("non-finite number");
    return String(v);
  }
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "string") return `'${v.replace(/'/g, "''")}'`;
  return lit(JSON.stringify(v));
}
export const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;
