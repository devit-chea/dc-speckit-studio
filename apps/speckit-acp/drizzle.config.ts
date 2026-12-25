import { defineConfig } from "drizzle-kit";

/** Generates SQL migrations from the registry schema; see specs/002-agent-session-registry/research.md R4. */
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/registry/schema.ts",
  out: "./drizzle",
});
