import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["three", "@react-three/uikit", "@react-three/uikit-default"],
};

export default nextConfig;
