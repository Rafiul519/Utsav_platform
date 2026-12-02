import { Hono } from "hono";
import type { Env } from "./env";
import { handle } from "./handler";
import { withStorage } from "./lib/storage";

// Thin Hono wrapper. All logic lives in handler.ts so it can be tested without the framework.
export const app = new Hono<{ Bindings: Env }>();
app.all("*", (c) => handle(c.req.raw, withStorage(c.env)));
export default app;
