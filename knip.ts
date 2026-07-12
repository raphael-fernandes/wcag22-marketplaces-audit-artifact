import type { KnipConfig } from "knip";

const config: KnipConfig = {
  entry: ["src/verify-setup.ts", "src/analysis/index.ts", "src/scripts/*.ts"],
  project: ["src/**/*.ts"],
};

export default config;
