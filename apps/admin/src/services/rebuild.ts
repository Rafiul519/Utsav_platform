import type { Deps, Env } from "../env";

// Workers Builds hooks live under /workers/builds/, Pages hooks under /pipelines/ (both are accepted).
const HOOK_RE =
  /^https:\/\/api\.cloudflare\.com\/client\/v4\/(?:workers\/builds|pipelines)\/deploy_hooks\/[A-Za-z0-9-]{8,80}$/;

/**
 * Asks for a showroom rebuild. Two ways, the first one that is set up wins:
 *   1. SHOWROOM_BUILD_HOOK_URL: a Cloudflare Deploy hook (when the showroom is built by Cloudflare Workers Builds).
 *   2. GITHUB_REPO + GITHUB_DISPATCH_TOKEN: GitHub (the `showroom-rebuild` workflow listens for this event).
 * (older note) Asks GitHub to rebuild the showroom (the `showroom-rebuild` workflow listens for this event).
 * Best effort: the change in the database is already saved, so a failure here must never undo it.
 * The Blog screen has a "Rebuild showroom" button to try again.
 * Needs GITHUB_REPO ("owner/name") and the secret GITHUB_DISPATCH_TOKEN (fine-grained token, contents: write... see README).
 */
export async function triggerShowroomRebuild(
  env: Pick<Env, "GITHUB_REPO" | "GITHUB_DISPATCH_TOKEN" | "SHOWROOM_BUILD_HOOK_URL">,
  deps: Pick<Deps, "fetch" | "notify">,
): Promise<boolean> {
  const hook = (env.SHOWROOM_BUILD_HOOK_URL ?? "").trim();
  if (hook) {
    if (!HOOK_RE.test(hook)) {
      await deps.notify?.("P3", "SHOWROOM_BUILD_HOOK_URL is not a Cloudflare deploy hook address");
      return false;
    }
    try {
      const f = deps.fetch ?? ((u: string, i?: RequestInit) => fetch(u, i));
      const res = await f(hook, { method: "POST" });
      if (res.ok) return true;
      await deps.notify?.("P3", `Showroom rebuild hook failed (HTTP ${res.status})`);
      return false;
    } catch {
      await deps.notify?.("P3", "Showroom rebuild hook failed (network)");
      return false;
    }
  }
  const repo = env.GITHUB_REPO ?? "";
  const token = env.GITHUB_DISPATCH_TOKEN ?? "";
  if (!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(repo) || !token) return false;
  try {
    const f = deps.fetch ?? ((u: string, i?: RequestInit) => fetch(u, i));
    const res = await f(`https://api.github.com/repos/${repo}/dispatches`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "utsav-admin",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ event_type: "showroom-rebuild" }),
    });
    if (res.status === 204) return true;
    await deps.notify?.("P3", `Showroom rebuild request failed (HTTP ${res.status})`);
    return false;
  } catch {
    await deps.notify?.("P3", "Showroom rebuild request failed (network)");
    return false;
  }
}
