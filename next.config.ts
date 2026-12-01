import type { NextConfig } from "next";

// The offline kit (deploy/Make-Kit.cmd) sets LUMINA_STANDALONE=1 to get a self-contained
// server in .next/standalone that runs with plain Node.js on the shop PC. Vercel builds
// do not set it and are unchanged.
const offlineKit = process.env.LUMINA_STANDALONE === "1";

const nextConfig: NextConfig = {
  ...(offlineKit
    ? {
        output: "standalone" as const,
        // Prisma loads its query engine by a computed path, which file tracing can miss.
        outputFileTracingIncludes: {
          "/*": ["node_modules/.prisma/client/*.node", "node_modules/.prisma/client/schema.prisma"],
        },
      }
    : {}),

  // Reduce JS bundle: only import the icons/utilities actually used at build time
  experimental: {
    optimizePackageImports: [
      "lucide-react",
      "@radix-ui/react-dialog",
      "@radix-ui/react-popover",
      "@radix-ui/react-select",
      "@radix-ui/react-tooltip",
      "date-fns",
      "recharts",
    ],
  },

  // Image optimisation — serve AVIF/WebP and cache aggressively
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [{ protocol: "https", hostname: "**" }],
    minimumCacheTTL: 3600,
  },

  // Compress responses
  compress: true,
};

export default nextConfig;
