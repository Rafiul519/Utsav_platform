import type { RateLimiter } from "../env";

/**
 * Checks one limiter. If the limiter itself breaks, we let the request through
 * (the form must keep working; Turnstile and the duplicate check still protect us) and the caller logs it.
 */
export async function withinLimit(
  limiter: RateLimiter | undefined,
  route: string,
  ip: string,
): Promise<boolean> {
  if (!limiter) return true;
  try {
    const r = await limiter.limit({ key: `${route}:${ip}` });
    return r.success;
  } catch {
    return true;
  }
}
