import type { Deps, Env } from "../env";

/**
 * Asks GitHub to rebuild the showroom (the `showroom-rebuild` workflow listens for this event).
 * Best effort: the change in the database is already saved, so a failure here must never undo it.
 * The Blog screen has a "Rebuild showroom" button to try again.
 * Needs GITHUB_REPO ("owner/name") and the secret GITHUB_DISPATCH_TOKEN (fine-grained token, contents: write... see README).
 */
export async function triggerShowroomRebuild(
  env: Pick<Env, "GITHUB_REPO" | "GITHUB_DISPATCH_TOKEN">,
  deps: Pick<Deps, "fetch" | "notify">,
): Promise<boolean> {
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
