import { defineConfig } from "cf/config";
import * as entrypoint from "./index.mjs" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "muse-bookkeeping-gateway",
    entrypoint,
    compatibilityDate: "2026-12-22",
    observability: {
      enabled: true,
      traces: { enabled: true, headSamplingRate: 0.05 },
    },
  },
});
