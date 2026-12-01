import { passes, runLoad } from "./lib/load-test";

/**
 * Staging load test (Decision D-15): 500 guests open one customer site at the same moment.
 *   npm run load-test -- https://c.staging.example.com/<slug>/ [total] [concurrency]
 * Passes only if every answer is HTTP 200 and p95 is 400 ms or less. Use a STAGING link, never a real customer's.
 */
const [url, totalArg, concArg] = process.argv.slice(2);
if (!url || !/^https:\/\//.test(url)) {
  console.error("Usage: npm run load-test -- https://<staging-site-url> [total=500] [concurrency=500]");
  process.exit(2);
}
const total = Number(totalArg ?? 500);
const r = await runLoad({ url, total, concurrency: Number(concArg ?? total) });
console.log(
  `requests=${r.total} ok=${r.ok} failed=${r.failed} p50=${r.p50.toFixed(0)}ms p95=${r.p95.toFixed(0)}ms p99=${r.p99.toFixed(0)}ms max=${r.max.toFixed(0)}ms`,
);
console.log(`statuses: ${JSON.stringify(r.statuses)}`);
if (!passes(r)) {
  console.error("FAIL: need all 200 and p95 <= 400 ms");
  process.exit(1);
}
console.log("PASS");
