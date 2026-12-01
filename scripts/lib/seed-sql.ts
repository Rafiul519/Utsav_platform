import { lit } from "./sql";

export interface SeedTemplate {
  slug: string;
  version: string;
  name: string;
  category: string;
  manifest: string;
  contentHash: string;
}

/**
 * Fictional data for a LOCAL or STAGING database (File Structure: seed-local.ts).
 * Every name, number and address here is made up. Never run this against production:
 * the CLI refuses --remote unless you also pass --i-know-this-is-not-production.
 */
export function buildSeedSql(o: {
  templates: SeedTemplate[];
  fixtureData: Record<string, unknown>;
  ownerEmail: string;
  now: Date;
}): string {
  const t = o.now.toISOString().replace(/\.\d{3}Z$/, "Z");
  const out: string[] = [];
  const add = (s: string) => out.push(`${s};`);

  add(
    `INSERT OR IGNORE INTO staff_users (id, email, name, role, status, created_at) VALUES ('seed-owner', ${lit(o.ownerEmail.toLowerCase())}, 'Seed Owner', 'owner', 'active', ${lit(t)})`,
  );
  add(
    `INSERT OR IGNORE INTO staff_users (id, email, name, role, status, created_at, created_by) VALUES ('seed-operator', 'operator@example.invalid', 'Seed Operator', 'operator', 'active', ${lit(t)}, 'seed-owner')`,
  );
  add(
    `INSERT OR IGNORE INTO staff_users (id, email, name, role, status, created_at, created_by) VALUES ('seed-viewer', 'viewer@example.invalid', 'Seed Viewer', 'viewer', 'active', ${lit(t)}, 'seed-owner')`,
  );

  let firstVersionId = "";
  o.templates.forEach((e, i) => {
    const tid = `seed-t${i}`;
    const vid = `seed-tv${i}`;
    if (i === 0) firstVersionId = vid;
    add(
      `INSERT OR IGNORE INTO templates (id, slug, name, category, status) VALUES (${lit(tid)}, ${lit(e.slug)}, ${lit(e.name)}, ${lit(e.category)}, 'active')`,
    );
    add(
      `INSERT OR IGNORE INTO template_versions (id, template_id, version, manifest, content_hash, status, released_at) VALUES (${lit(vid)}, (SELECT id FROM templates WHERE slug = ${lit(e.slug)}), ${lit(e.version)}, ${lit(e.manifest)}, ${lit(e.contentHash)}, 'released', ${lit(t)})`,
    );
  });
  if (!firstVersionId) throw new Error("seed needs at least one template");
  const version = `(SELECT id FROM template_versions ORDER BY released_at, id LIMIT 1)`;

  add(
    `INSERT OR IGNORE INTO price_presets (id, label, duration_days, price_amount_inr, sort_order, created_by, created_at, updated_at) VALUES ('seed-p1', 'Standard 90 days', 90, 499, 1, 'seed-owner', ${lit(t)}, ${lit(t)}), ('seed-p2', 'Long 180 days', 180, 799, 2, 'seed-owner', ${lit(t)}, ${lit(t)})`,
  );

  const people: Array<[string, string, string, string]> = [
    ["seed-c1", "Asha Verma", "+919999000001", "new"],
    ["seed-c2", "Ravi Kumar", "+919999000002", "collecting"],
    ["seed-c3", "Neha Singh", "+919999000003", "building"],
    ["seed-c4", "Imran Khan", "+919999000004", "cancelled"],
    ["seed-c5", "Priya Nair", "+919999000005", "building"],
  ];
  people.forEach(([cid, name, phone, status], i) => {
    add(
      `INSERT OR IGNORE INTO customers (id, name, phone_e164, created_at, updated_at) VALUES (${lit(cid)}, ${lit(name)}, ${lit(phone)}, ${lit(t)}, ${lit(t)})`,
    );
    const data = status === "building" ? o.fixtureData : {};
    add(
      `INSERT OR IGNORE INTO orders (id, ref_code, customer_id, source, template_version_id, lang, status, status_changed_at, data, lifetime_days, price_amount_inr, created_by, created_at, updated_at) VALUES (${lit(`seed-o${i + 1}`)}, ${lit(`DC-${1041 + i}`)}, ${lit(cid)}, 'phone', ${version}, 'en', ${lit(status)}, ${lit(t)}, ${lit(JSON.stringify(data))}, 90, 499, 'seed-operator', ${lit(t)}, ${lit(t)})`,
    );
  });
  add(`INSERT OR REPLACE INTO counters (name, value) VALUES ('order', ${1040 + people.length})`);

  add(
    `INSERT OR IGNORE INTO blog_posts (id, lang, topic, slug, title, excerpt, body, status, published_at, created_by, created_at, updated_at) VALUES ('seed-b1', 'en', 'birthday', 'planning-a-birthday-invite', 'Planning a birthday invite', 'A few simple ideas.', '<p>Start with the date. See our <a href="/templates/birthday/">birthday templates</a>.</p>', 'published', ${lit(t)}, 'seed-operator', ${lit(t)}, ${lit(t)}), ('seed-b2', 'en', 'birthday', 'draft-idea', 'A draft idea', '', '<p>Draft.</p>', 'draft', NULL, 'seed-operator', ${lit(t)}, ${lit(t)})`,
  );
  const till = new Date(o.now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
  add(
    `INSERT OR IGNORE INTO offers (id, title, details, valid_till, applies_to_kind, active, updated_by, updated_at) VALUES ('seed-of1', 'Seed offer', 'Sample details', ${lit(till)}, 'all', 1, 'seed-owner', ${lit(t)})`,
  );
  add(
    `INSERT OR IGNORE INTO redirects (id, from_path, to_path, status_code, created_by, created_at) VALUES ('seed-r1', '/old-page/', '/templates/', 301, 'seed-owner', ${lit(t)})`,
  );
  return `${out.join("\n")}\n`;
}
