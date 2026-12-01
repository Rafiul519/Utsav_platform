import { describe, expect, it } from "vitest";
import { b2Config, sigV4 } from "../../apps/admin/src/jobs/b2";
import { backupJob, dumpDatabase, restoreCheck } from "../../apps/admin/src/jobs/backup";
import { canaryJob } from "../../apps/admin/src/jobs/canary";
import {
  decryptBytes,
  encryptBytes,
  gunzip,
  gzip,
  sha256Hex,
} from "../../apps/admin/src/jobs/crypto";
import { healthPing, telegramNotifier } from "../../apps/admin/src/jobs/notify";
import { runJob } from "../../apps/admin/src/jobs/runner";
import {
  CRON_5MIN,
  CRON_DAILY,
  CRON_HOURLY,
  runScheduled,
} from "../../apps/admin/src/jobs/schedule";
import { approved, b2Env, count, fakeB2, key } from "../helpers/site-fixture";

const fails = async (p: Promise<unknown>) => {
  try {
    await p;
    return false;
  } catch {
    return true;
  }
};
const text = (b: Uint8Array) => new TextDecoder().decode(b);
function alerts() {
  const sent: Array<{ level: string; text: string }> = [];
  return {
    sent,
    notify: async (level: "P1" | "P2" | "P3", t: string) => void sent.push({ level, text: t }),
  };
}

describe("crypto", () => {
  it("gzip then AES-GCM round-trips; the ciphertext holds no plain text; wrong key or a flipped byte fails", async () => {
    const plain = new TextEncoder().encode("Asha 9876543210 ".repeat(50));
    const blob = await encryptBytes(b2Env.BACKUP_KEY, await gzip(plain));
    expect(text(blob).includes("Asha")).toBe(false);
    expect(text(await gunzip(await decryptBytes(b2Env.BACKUP_KEY, blob)))).toBe(text(plain));
    const other = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
    expect(await fails(decryptBytes(other, blob))).toBe(true);
    const bad = blob.slice();
    bad[40] = (bad[40] ?? 0) ^ 1;
    expect(await fails(decryptBytes(b2Env.BACKUP_KEY, bad))).toBe(true);
    expect(await fails(encryptBytes(btoa("short"), plain))).toBe(true);
  });
  it("every encryption uses a fresh IV", async () => {
    const a = await encryptBytes(b2Env.BACKUP_KEY, new Uint8Array([1, 2, 3]));
    const b = await encryptBytes(b2Env.BACKUP_KEY, new Uint8Array([1, 2, 3]));
    expect(text(a.slice(0, 12)) === text(b.slice(0, 12))).toBe(false);
  });
  it("sha256 known value", async () => {
    expect(await sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });
});

describe("SigV4", () => {
  it("matches the AWS 'get-vanilla' test vector", async () => {
    const r = await sigV4({
      method: "GET",
      canonicalUri: "/",
      query: {},
      headers: { host: "example.amazonaws.com", "x-amz-date": "20150830T123600Z" },
      payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      region: "us-east-1",
      service: "service",
      keyId: "AKIDEXAMPLE",
      secret: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
      amzDate: "20150830T123600Z",
    });
    expect(r.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
    );
  });
  it("b2Config needs all four settings", () => {
    expect(b2Config({})).toBe(null);
    expect(
      b2Config({
        B2_ENDPOINT: "https://s3.x.backblazeb2.com/",
        B2_BUCKET: "b",
        B2_KEY_ID: "k",
        B2_APP_KEY: "a",
      })?.endpoint,
    ).toBe("https://s3.x.backblazeb2.com");
  });
});

describe("backup and restore check", () => {
  it("dump counts match the database and end with a manifest", async () => {
    const { s } = await approved();
    const d = await dumpDatabase(s.env.CORE_DB, "core", "2026-12-01T00:00:00Z");
    const lines = text(d.bytes)
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { t: string; tables?: Record<string, number> });
    expect(lines[lines.length - 1]?.t).toBe("manifest");
    expect(d.tables.orders).toBe(count(s.core, "SELECT COUNT(*) n FROM orders"));
    expect(d.tables.audit_log).toBe(count(s.core, "SELECT COUNT(*) n FROM audit_log"));
    expect(lines.filter((l) => l.t === "schema").length > 10).toBe(true);
  });
  it("backupJob uploads encrypted databases and photos; nothing personal in B2; restoreCheck passes", async () => {
    const { s } = await approved({ paid: true });
    const b2 = fakeB2();
    const env = { ...s.env, ...b2Env };
    const deps = { ...s.deps, fetch: b2.fetch };
    const r = await backupJob(env, deps);
    expect(Number(r.core_rows) > 0).toBe(true);
    const keys = [...b2.objects.keys()];
    expect(keys.some((k) => k.startsWith("db/core/") && k.endsWith(".ndjson.gz.enc"))).toBe(true);
    expect(keys.some((k) => k.startsWith("db/intake/"))).toBe(true);
    expect(keys.some((k) => k.startsWith("photos/masters/") && k.endsWith(".enc"))).toBe(true);
    for (const v of b2.objects.values()) {
      const t = text(v);
      expect(t.includes("Asha") || t.includes("9876543210") || t.includes("Happy Day")).toBe(false);
    }
    expect(b2.requests.every((q) => q.auth.startsWith("AWS4-HMAC-SHA256 Credential=keyid/"))).toBe(
      true,
    );
    const chk = await restoreCheck(env, deps);
    expect(Number(chk.core_tables) > 10).toBe(true);
    expect(chk.core_drift).toBe(0);
  });
  it("restoreCheck fails when a backup is damaged, missing, or the key is wrong", async () => {
    const { s } = await approved();
    const b2 = fakeB2();
    const env = { ...s.env, ...b2Env };
    const deps = { ...s.deps, fetch: b2.fetch };
    expect(await fails(restoreCheck(env, deps))).toBe(true); // no backup yet
    await backupJob(env, deps);
    const k = [...b2.objects.keys()].find((x) => x.startsWith("db/core/")) as string;
    const good = b2.objects.get(k) as Uint8Array;
    const bad = good.slice();
    bad[bad.length - 5] = (bad[bad.length - 5] ?? 0) ^ 1;
    b2.objects.set(k, bad);
    expect(await fails(restoreCheck(env, deps))).toBe(true);
    b2.objects.set(k, good);
    expect(
      await fails(
        restoreCheck(
          { ...env, BACKUP_KEY: btoa(String.fromCharCode(...new Uint8Array(32).fill(7))) },
          deps,
        ),
      ),
    ).toBe(true);
    expect((await restoreCheck(env, deps)).core_drift).toBe(0);
  });
  it("without B2 settings or key: honest 'skipped', nothing sent", async () => {
    const { s } = await approved();
    const b2 = fakeB2();
    expect((await backupJob({ ...s.env }, { ...s.deps, fetch: b2.fetch })).skipped).toBe(true);
    expect(
      (
        await backupJob(
          { ...s.env, ...b2Env, BACKUP_KEY: undefined },
          { ...s.deps, fetch: b2.fetch },
        )
      ).skipped,
    ).toBe(true);
    expect(b2.requests.length).toBe(0);
  });
  it("photos are copied oldest-first with a watermark so a later run continues", async () => {
    const { s } = await approved();
    for (let i = 0; i < 3; i++) {
      await s.PRIVATE.put(`masters/extra${i}/master.webp`, `p${i}`);
      s.PRIVATE.setUploaded(`masters/extra${i}/master.webp`, new Date(2026, 10, 1 + i));
    }
    const b2 = fakeB2();
    const env = { ...s.env, ...b2Env };
    const deps = { ...s.deps, fetch: b2.fetch };
    const run = await runJob(env, "backup", deps, () => backupJob(env, deps));
    expect(run.ok).toBe(true);
    const first = b2.objects.size;
    const run2 = await runJob(env, "backup", deps, () => backupJob(env, deps));
    expect(run2.summary.photosPending).toBe(0);
    expect(b2.objects.size >= first).toBe(true);
  });
});

describe("canary", () => {
  const siteEnv = {
    CANARY_LIVE_SLUG: "live00000000000a",
    CANARY_LIVE_MARKER: "CANARY-OK",
    CANARY_WITHDRAWN_SLUG: "gone00000000000b",
    CANARY_PASSWORD_SLUG: "gate00000000000c",
    SHOWROOM_ORIGIN: "https://www.example.com",
  };
  function net(over: Record<string, { status: number; body?: string }> = {}) {
    const base: Record<string, { status: number; body?: string }> = {
      "https://www.example.com/": { status: 200 },
      "https://api.example.com/healthz": { status: 200 },
      "https://c.example.com/live00000000000a/": { status: 200, body: "hello CANARY-OK" },
      "https://c.example.com/gone00000000000b/": { status: 404 },
      "https://c.example.com/gate00000000000c/": { status: 200, body: "enter password" },
      ...over,
    };
    return async (u: string) =>
      new Response(base[u]?.body ?? "", { status: base[u]?.status ?? 500 });
  }
  it("all good: no failures, no alert", async () => {
    const { s } = await approved();
    const a = alerts();
    const r = await runJob({ ...s.env, ...siteEnv } as never, "canary", s.deps, () =>
      canaryJob({ ...s.env, ...siteEnv }, { ...s.deps, fetch: net(), notify: a.notify }),
    );
    expect(r.summary.failed).toBe("");
    expect(a.sent.length).toBe(0);
  });
  it("one failure is ignored, two in a row alert (P1 for a guest-facing check)", async () => {
    const { s } = await approved();
    const a = alerts();
    const deps = {
      ...s.deps,
      fetch: net({ "https://c.example.com/live00000000000a/": { status: 200, body: "no marker" } }),
      notify: a.notify,
    };
    const run = () =>
      runJob(s.env, "canary", deps, () => canaryJob({ ...s.env, ...siteEnv }, deps));
    const r1 = await run();
    expect(r1.summary.failed).toBe("canary_live");
    expect(a.sent.length).toBe(0);
    await run();
    expect(a.sent.length).toBe(1);
    expect(a.sent[0]?.level).toBe("P1");
    expect(a.sent[0]?.text.includes("canary_live")).toBe(true);
  });
  it("a withdrawn canary that answers 200, a password page that leaks the marker, a down intake and a thrown fetch all count as failures", async () => {
    const { s } = await approved();
    const deps = {
      ...s.deps,
      fetch: net({
        "https://c.example.com/gone00000000000b/": { status: 200 },
        "https://c.example.com/gate00000000000c/": { status: 200, body: "CANARY-OK" },
        "https://api.example.com/healthz": { status: 503 },
      }),
    };
    const r = await canaryJob({ ...s.env, ...siteEnv }, deps);
    expect(r.failed).toBe("intake,canary_withdrawn,canary_gate");
    const thrown = await canaryJob(
      { ...s.env, ...siteEnv },
      {
        ...s.deps,
        fetch: async () => {
          throw new Error("net");
        },
      },
    );
    expect(String(thrown.failed).includes("showroom")).toBe(true);
  });
  it("optional checks are skipped when their settings are missing; the bucket test object is removed", async () => {
    const { s } = await approved();
    const r = await canaryJob(s.env, { ...s.deps, fetch: net() });
    expect(r.failed).toBe("");
    expect([...s.PRIVATE.m.keys()].some((k) => k.startsWith("canary/"))).toBe(false);
  });
});

describe("notifier and heartbeat", () => {
  it("telegram: posts references only; without secrets it sends nothing; a failing fetch never throws", async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const f = async (url: string, i?: RequestInit) => {
      calls.push({ url, body: String(i?.body) });
      return new Response("");
    };
    await telegramNotifier({}, f)("P1", "x");
    expect(calls.length).toBe(0);
    await telegramNotifier({ TELEGRAM_BOT_TOKEN: "T", ALERT_CHAT_ID: "C" }, f)("P2", "Backup old");
    expect(calls[0]?.url).toBe("https://api.telegram.org/botT/sendMessage");
    expect(JSON.parse(calls[0]?.body ?? "{}").text).toBe("[P2] Backup old");
    await telegramNotifier({ TELEGRAM_BOT_TOKEN: "T", ALERT_CHAT_ID: "C" }, async () => {
      throw new Error("down");
    })("P1", "x");
  });
  it("healthchecks: success and /fail URLs, nothing without a base URL", async () => {
    const urls: string[] = [];
    const f = async (u: string) => (urls.push(u), new Response(""));
    await healthPing({}, f)("canary", true);
    await healthPing({ HEALTHCHECK_URL: "https://hc-ping.com/KEY/" }, f)("canary", true);
    await healthPing({ HEALTHCHECK_URL: "https://hc-ping.com/KEY" }, f)("backup", false);
    expect(urls).toEqual(["https://hc-ping.com/KEY/canary", "https://hc-ping.com/KEY/backup/fail"]);
  });
});

describe("runScheduled", () => {
  it("each cron line runs its own jobs and records them in job_runs", async () => {
    const { s } = await approved();
    const b2 = fakeB2();
    const env = {
      ...s.env,
      ...b2Env,
      ADMIN_ORIGIN: "",
      ACCESS_TEAM_DOMAIN: "",
      ACCESS_AUD: "",
      FORM_TOKEN_KEY: "",
      COOKIE_KEYS: "",
      BUILD_TOKEN: "",
    } as never;
    const deps = {
      ...s.deps,
      fetch: async (u: string, i?: RequestInit) =>
        u.includes("backblazeb2") ? b2.fetch(u, i) : new Response("", { status: 200 }),
    };
    expect(await runScheduled(CRON_5MIN, env, deps, "r")).toEqual(["canary", "approvals-import"]);
    expect(await runScheduled(CRON_HOURLY, env, deps, "r")).toEqual(["reconcile", "problems-fold"]);
    s.clock.now = new Date("2026-12-02T21:00:00Z"); // a Wednesday
    expect(await runScheduled(CRON_DAILY, env, deps, "r")).toEqual(["daily-jobs", "backup"]);
    s.clock.now = new Date("2026-12-06T21:00:00Z"); // a Sunday
    expect(await runScheduled(CRON_DAILY, env, deps, "r")).toEqual([
      "daily-jobs",
      "backup",
      "restore-check",
    ]);
    expect(await runScheduled("1 2 3 4 5", env, deps, "r")).toEqual([]);
    const failed = count(s.core, "SELECT COUNT(*) n FROM job_runs WHERE status='failed'");
    expect(failed).toBe(0);
    expect(count(s.core, "SELECT COUNT(*) n FROM job_runs")).toBe(2 + 2 + 2 + 3);
  });
});
