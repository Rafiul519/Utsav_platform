/** Staging load test helpers (Decision D-15: 500 guests at once, p95 under 400 ms). */

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i] ?? 0;
}

export interface LoadResult {
  total: number;
  ok: number;
  failed: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  statuses: Record<string, number>;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Sends `total` GET requests with at most `concurrency` at the same moment. Counts only HTTP 200 as ok. */
export async function runLoad(o: {
  url: string;
  total: number;
  concurrency: number;
  fetchFn?: Fetch;
  clock?: () => number;
}): Promise<LoadResult> {
  const f: Fetch = o.fetchFn ?? ((u, i) => fetch(u, i));
  const now = o.clock ?? (() => performance.now());
  const times: number[] = [];
  const statuses: Record<string, number> = {};
  let next = 0;
  async function worker() {
    while (next < o.total) {
      next++;
      const t0 = now();
      let label: string;
      try {
        const r = await f(o.url, { redirect: "manual" });
        await r.arrayBuffer();
        label = String(r.status);
      } catch {
        label = "error";
      }
      times.push(now() - t0);
      statuses[label] = (statuses[label] ?? 0) + 1;
    }
  }
  await Promise.all(Array.from({ length: Math.min(o.concurrency, o.total) }, worker));
  const sorted = [...times].sort((a, b) => a - b);
  const ok = statuses["200"] ?? 0;
  return {
    total: o.total,
    ok,
    failed: o.total - ok,
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    p99: percentile(sorted, 99),
    max: sorted[sorted.length - 1] ?? 0,
    statuses,
  };
}

export const passes = (r: LoadResult, p95LimitMs = 400) => r.failed === 0 && r.p95 <= p95LimitMs;
