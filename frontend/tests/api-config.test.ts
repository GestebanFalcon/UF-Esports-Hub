import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

const frontendDirectory = fileURLToPath(new URL("..", import.meta.url));

async function developmentScripts(configure: string): Promise<string[]> {
  const server = Bun.spawn({
    cmd: [process.execPath, "--hot", "--eval", `${configure} await import("./src/server.ts");`],
    cwd: frontendDirectory,
    env: { ...process.env, PORT: "0", NODE_ENV: "development" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const deadline = setTimeout(() => server.kill(), 15_000);
  const reader = server.stdout.getReader();

  try {
    const decoder = new TextDecoder();
    let output = "";
    let origin: string | undefined;
    while (!origin) {
      const { value, done } = await reader.read();
      if (done) {
        throw new Error(`Development server failed to start: ${await new Response(server.stderr).text()}`);
      }
      output += decoder.decode(value, { stream: true });
      origin = /UF Esports Hub running at (http:\/\/[^\s]+)/.exec(output)?.[1];
    }

    const response = await Bun.fetch(origin);
    expect(response.ok).toBe(true);
    const html = await response.text();
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)];
    expect(scripts.length).toBeGreaterThan(0);
    return await Promise.all(scripts.map(async ([, path]) => {
      const script = await Bun.fetch(new URL(path!, origin));
      expect(script.ok).toBe(true);
      return script.text();
    }));
  } finally {
    clearTimeout(deadline);
    reader.releaseLock();
    server.kill();
    await server.exited;
  }
}

for (const [description, configuredOrigin, expectedOrigin] of [
  ["unset", undefined, "http://localhost:3001"],
  ["blank", "   ", "http://localhost:3001"],
  ["custom with trailing slashes", " https://api.example.test:8443/// ", "https://api.example.test:8443"],
] as const) {
  const configure = configuredOrigin === undefined
    ? "delete process.env.BUN_PUBLIC_API_ORIGIN;"
    : `process.env.BUN_PUBLIC_API_ORIGIN = ${JSON.stringify(configuredOrigin)};`;

  test(`uses the ${description} API origin in runtime clients and browser bundles`, () => {
    const result = Bun.spawnSync({
      cmd: [process.execPath, "--eval", `
        ${configure}
        const config = await import("./src/config/api");
        const { default: apiOrigin } = await import("./scripts/api-origin-plugin");
        const { runInNewContext } = await import("node:vm");
        const bundle = await Bun.build({
          entrypoints: ["./src/config/api.ts"],
          plugins: [apiOrigin],
          target: "browser",
          format: "cjs",
        });
        if (!bundle.success) throw new AggregateError(bundle.logs);
        const module = { exports: {} };
        runInNewContext(await bundle.outputs[0].text(), { module, exports: module.exports });
        const browser = module.exports;
        console.log(JSON.stringify({
          origin: config.API_ORIGIN,
          auth: config.AUTH_API_URL,
          profile: config.apiUrl("/api/me/profile"),
          teams: config.apiUrl("/api/teams"),
          browserOrigin: browser.API_ORIGIN,
          browserAuth: browser.AUTH_API_URL,
          browserProfile: browser.apiUrl("/api/me/profile"),
          browserTeams: browser.apiUrl("/api/teams"),
        }));
      `],
      cwd: frontendDirectory,
      stdout: "pipe",
      stderr: "pipe",
    });

    expect(new TextDecoder().decode(result.stderr)).toBe("");
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(new TextDecoder().decode(result.stdout))).toEqual({
      origin: expectedOrigin,
      auth: `${expectedOrigin}/api/auth`,
      profile: `${expectedOrigin}/api/me/profile`,
      teams: `${expectedOrigin}/api/teams`,
      browserOrigin: expectedOrigin,
      browserAuth: `${expectedOrigin}/api/auth`,
      browserProfile: `${expectedOrigin}/api/me/profile`,
      browserTeams: `${expectedOrigin}/api/teams`,
    });
  });

  test(`serves the ${description} API origin without Node globals during development`, async () => {
    const scripts = await developmentScripts(configure);
    const source = scripts.join("\n");
    expect(source.includes("process.env.BUN_PUBLIC_API_ORIGIN")).toBe(false);
    expect(source.includes(JSON.stringify(expectedOrigin))).toBe(true);
  }, 20_000);
}
