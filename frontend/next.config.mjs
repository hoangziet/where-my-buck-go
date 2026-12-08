const backendOrigin = process.env.BACKEND_ORIGIN ?? "http://127.0.0.1:5000";

/** @type {import("next").NextConfig} */
const nextConfig = {
  cacheComponents: true,
  experimental: {
    // Chat requests make several LLM calls; match gunicorn's 90s worker timeout instead of the 30s default.
    proxyTimeout: 90000,
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backendOrigin}/api/:path*` }];
  },
};

export default nextConfig;
