import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin the workspace root to this folder; otherwise Turbopack picks the parent
  // (it also has a package-lock.json), which breaks next/font/google resolution.
  turbopack: {
    root: path.join(__dirname),
  },
  typescript: {
    ignoreBuildErrors: false,
  },
};

export default nextConfig;
