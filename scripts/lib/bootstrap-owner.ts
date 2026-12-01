import { lit } from "./sql";

const EMAIL_RE = /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/;

/**
 * The very first Owner cannot be added from the panel (nobody can sign in yet), so this makes the
 * one SQL line that does it. It refuses to run when an owner already exists.
 */
export function bootstrapOwnerSql(email: string, name: string, now: Date): string {
  const e = email.trim().toLowerCase();
  const n = name.trim();
  if (!EMAIL_RE.test(e)) throw new Error("email sahi nahi hai");
  if (n.length < 1 || n.length > 80) throw new Error("naam 1 se 80 akshar ka ho");
  const at = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  return `INSERT INTO staff_users (id, email, name, role, status, created_at)
SELECT ${lit(crypto.randomUUID())}, ${lit(e)}, ${lit(n)}, 'owner', 'active', ${lit(at)}
WHERE NOT EXISTS (SELECT 1 FROM staff_users WHERE role = 'owner');
`;
}
