import "dotenv/config";

export interface FeedServerConfig { apiKey?: string | undefined; mode: "twelvedata" | "sim"; port: number; symbols: string[]; }

export function readConfig(env: NodeJS.ProcessEnv = process.env): FeedServerConfig {
  const requested = env.FEED_MODE === "twelvedata" ? "twelvedata" : "sim";
  return { apiKey: env.TWELVE_DATA_API_KEY, mode: requested === "twelvedata" && env.TWELVE_DATA_API_KEY ? "twelvedata" : "sim", port: Number(env.PORT ?? 8787), symbols: (env.SYMBOLS ?? "BTC/USD,ETH/USD,EUR/USD").split(",").map((symbol) => symbol.trim()).filter(Boolean) };
}
