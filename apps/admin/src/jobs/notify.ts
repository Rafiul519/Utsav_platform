import type { Deps, Env } from "../env";

type Fetch = NonNullable<Deps["fetch"]>;
const defaultFetch: Fetch = (u, i) => fetch(u, i);

/**
 * Telegram alert (Decision D-12). The text must only hold references and codes, never names, phones or free text.
 * Without the two secrets the alert is only logged, so a missing secret never breaks a job.
 */
export function telegramNotifier(
  env: Pick<Env, "TELEGRAM_BOT_TOKEN" | "ALERT_CHAT_ID">,
  f: Fetch = defaultFetch,
): NonNullable<Deps["notify"]> {
  return async (level, text) => {
    console.log(
      JSON.stringify({
        level: level === "P3" ? "info" : "warn",
        msg: "alert",
        alert: level,
        text: text.slice(0, 200),
      }),
    );
    if (!env.TELEGRAM_BOT_TOKEN || !env.ALERT_CHAT_ID) return;
    try {
      await f(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: env.ALERT_CHAT_ID,
          text: `[${level}] ${text}`.slice(0, 500),
        }),
      });
    } catch {
      // The alert channel being down must not break the job. Healthchecks.io is the second channel.
    }
  };
}

/** Heartbeat to Healthchecks.io: GET <base>/<job> on success, <base>/<job>/fail on failure. */
export function healthPing(
  env: Pick<Env, "HEALTHCHECK_URL">,
  f: Fetch = defaultFetch,
): NonNullable<Deps["ping"]> {
  return async (job, ok) => {
    if (!env.HEALTHCHECK_URL) return;
    try {
      await f(`${env.HEALTHCHECK_URL.replace(/\/$/, "")}/${job}${ok ? "" : "/fail"}`, {
        method: "GET",
      });
    } catch {
      // ignore: a missing ping is exactly what the outside switch is for
    }
  };
}
