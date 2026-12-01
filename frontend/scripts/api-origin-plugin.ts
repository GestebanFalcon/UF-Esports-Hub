import type { BunPlugin } from "bun";
import { API_ORIGIN } from "../src/config/api";

export default {
  name: "api-origin",
  setup(build) {
    // The development HTML bundler does not apply changes to config.define.
    // Replace the public setting during loading so HMR also receives a literal.
    build.onLoad({ filter: /[/\\]src[/\\]config[/\\]api\.ts$/ }, async ({ path }) => ({
      loader: "ts",
      contents: (await Bun.file(path).text()).replace(
        "process.env.BUN_PUBLIC_API_ORIGIN",
        () => JSON.stringify(API_ORIGIN),
      ),
    }));
  },
} satisfies BunPlugin;
