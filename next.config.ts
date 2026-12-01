import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emits .next/standalone for a small Docker image.
  output: "standalone",
  // /setup can carry the one-time token in its URL (#212). Never send it on
  // as a referrer, and never cache the page.
  async headers() {
    return [
      {
        source: "/setup",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
