import { spawn } from "node:child_process";

const commands = [
  ["pnpm", ["build"]],
  ["pnpm", ["--filter", "@pulse/feed-server", "dev"]],
  ["pnpm", ["--filter", "@pulse/demo", "dev"]],
];
const children = [];
for (const [command, args] of commands) {
  const child = spawn(command, args, { stdio: "inherit", shell: true });
  children.push(child);
  if (args.at(-1) === "build") await new Promise((resolve, reject) => { child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command} ${args.join(" ")} failed`))); });
}
let stopping = false;
const stop = () => { if (stopping) return; stopping = true; for (const child of children) child.kill(); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("exit", stop);
