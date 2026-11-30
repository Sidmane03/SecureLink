import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  outputFileTracingRoot: process.cwd(),
};

export default config;
