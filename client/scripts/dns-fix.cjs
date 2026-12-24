/**
 * Preloaded via NODE_OPTIONS="--require ./scripts/dns-fix.cjs" so every Node
 * child process this app spawns (build workers, dev analysis processes) uses
 * public DNS resolvers instead of a possibly-dead local proxy.
 *
 * Background: Node's c-ares default pointed at 127.0.0.1, which is a local
 * DNS proxy that is not always running (see server/README.md). Windows
 * itself resolves fine, which is why browsers work while Node fails.
 * Harmless when the default resolver is healthy.
 *
 * The main Next process fixes itself in next.config.mjs (plain loader
 * context); this preload covers the child processes that never evaluate the
 * config.
 */
try {
  require("node:dns").setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4", "9.9.9.9"]);
} catch {
  /* resolver already fine or dns module unavailable — ignore */
}
