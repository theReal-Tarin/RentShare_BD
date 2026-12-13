import type { NextConfig } from "next";

import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

// Generate utilities before the production bundle. This keeps the native
// Turbopack CSS pipeline free of per-file Node loader workers.
async function buildTheme() {
  const { compile } = await import("@tailwindcss/node");
  const { Scanner } = await import("@tailwindcss/oxide");
  const base = resolve("app");
  const from = resolve(base, "globals.css");
  const compiler = await compile(await readFile(from, "utf8"), {
    base, from, onDependency() { /* full scan on every production build */ },
  });
  const scanner = new Scanner({sources:[
    {base, pattern:"**/*.{ts,tsx,js,jsx}", negated:false}, ...compiler.sources,
  ]});
  const css = compiler.build(scanner.scan());
  if (!css.includes(".min-h-screen") || !css.includes(".text-xl") || !css.includes("data-theme")) {
    throw new Error("Required styles missing from the production theme");
  }
  await mkdir("build", {recursive:true});
  const file = resolve("build", "rentshare-theme.css");
  const temp = file + "." + process.pid;
  await writeFile(temp, css, {flag:"wx"});
  await rename(temp, file);
}

export default async function nextConfig(phase: string): Promise<NextConfig> {
  const production = phase === PHASE_PRODUCTION_BUILD;
  if (production) await buildTheme();
  return {
    poweredByHeader: false,
    async headers() {
      return [{
        source: "/:path*",
        headers: [
          {key: "X-Content-Type-Options", value: "nosniff"},
          {key: "Referrer-Policy", value: "no-referrer"},
          {key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'"},
        ],
      }];
    },
    // Also compile Tailwind in the optional Webpack build. Turbopack remains the default.
    webpack(config) {
      config.resolve.alias["rentshare-theme.css"] = resolve("app/globals.css");
      config.module.rules.push({
        test: /[\\/]app[\\/].*\.css$/,
        enforce: "pre",
        use: ["@tailwindcss/turbopack"],
      });
      return config;
    },
    experimental: {
      agentFeedback: true,
    },
    cacheComponents: true,
    partialPrefetching: true,
    turbopack: production ? {
      resolveAlias: {"rentshare-theme.css": "./build/rentshare-theme.css"},
    } : {
      resolveAlias: {"rentshare-theme.css": "./app/globals.css"},
      rules: {
        "*.css": {
          loaders: ["@tailwindcss/turbopack"],
          as: "*.css",
        },
      },
    },
  };
}
