import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // build enxuto para Docker: .next/standalone traz o servidor e só as dependências usadas
  output: "standalone",
  // monorepo: rastreia arquivos a partir da raiz do repositório
  outputFileTracingRoot: path.join(__dirname, "../.."),
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
