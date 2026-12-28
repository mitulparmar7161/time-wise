import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Used as it is, because bundling breaks its optional parts
  serverExternalPackages: ["ws"],
  // The extension's own files, which /api/extension puts into a zip
  outputFileTracingIncludes: {
    "/api/extension": ["./extension/*.js", "./extension/*.txt", "./extension/icons/*.png"],
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "placehold.co",
        port: "",
        pathname: "/**",
      },
    ],
  },
};

export default nextConfig;
