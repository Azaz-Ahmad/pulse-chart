import { existsSync } from "node:fs";
import { dirname, join, parse } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

export interface FeedServerConfig { apiKey?: string | undefined; mode: "twelvedata" | "sim"; sourceReason?: string | undefined; port: number; symbols: string[]; }

function findRepoRoot(startDirectory: string): string {
  let directory = startDirectory;
  while (directory !== parse(directory).root) {
    if (existsSync(join(directory, "pnpm-workspace.yaml"))) return directory;
    directory = dirname(directory);
  }
  return startDirectory;
}

const repoRoot = findRepoRoot(dirname(fileURLToPath(import.meta.url)));
dotenv.config({ path: join(repoRoot, ".env") });

export function readConfig(env: NodeJS.ProcessEnv = process.env): FeedServerConfig {
  const requested = env.FEED_MODE === "twelvedata" ? "twelvedata" : "sim";
  const hasKey = Boolean(env.TWELVE_DATA_API_KEY);
  const mode = requested === "twelvedata" && hasKey ? "twelvedata" : "sim";
  const sourceReason = mode === "sim" ? (hasKey ? "FEED_MODE=sim" : "no TWELVE_DATA_API_KEY") : undefined;
  return { apiKey: env.TWELVE_DATA_API_KEY, mode, sourceReason, port: Number(env.PORT ?? 8787), symbols: (env.SYMBOLS ?? "BTC/USD,ETH/USD,SOL/USD").split(",").map((symbol) => symbol.trim()).filter(Boolean) };
}
