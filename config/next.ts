import path from "node:path";
import type { NextConfig } from "next";

/** Shared build and response headers; neither app imports the other's code. */
export function trackerNextConfig(appDirectory: string): NextConfig {
  const workspaceRoot = path.resolve(appDirectory, "../..");
  return {
    poweredByHeader: false,
    devIndicators: false,
    transpilePackages: ["@movement/ui", "@movement/tracker"],
    turbopack: { root: workspaceRoot },
    outputFileTracingRoot: workspaceRoot,
    async headers() {
      return [{ source: "/:path*", headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }
      ] }];
    }
  };
}
