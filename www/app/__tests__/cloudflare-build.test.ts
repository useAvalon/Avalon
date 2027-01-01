import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const wrapper = resolve(import.meta.dirname, "../../build.mjs");

function runBuild(fakeVite: string) {
	const cwd = mkdtempSync(join(tmpdir(), "avalon-www-build-"));
	try {
		writeFileSync(join(cwd, "bunx"), "#!/bin/sh\nexec node vite.cjs\n", { mode: 0o755 });
		writeFileSync(
			join(cwd, "vite.cjs"),
			`
			const { mkdirSync, writeFileSync } = require("node:fs");
			mkdirSync("dist/_worker.js", { recursive: true });
			${fakeVite}
			`,
		);
		writeFileSync(join(cwd, "post-build.mjs"), 'console.log("post-build ran");');
		return spawnSync("node", [wrapper], {
			cwd,
			env: {
				...process.env,
				PATH: `${cwd}${delimiter}${process.env.PATH}`,
				NITRO_PRESET: "cloudflare_pages",
			},
			encoding: "utf8",
			timeout: 15_000,
		});
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}

describe("website Cloudflare Pages build", () => {
	it("waits for the Nitro manifest, then stops Vite with open handles", () => {
		const result = runBuild(`
			writeFileSync("dist/_worker.js/index.js", "export default {};");
			setTimeout(() => {
				writeFileSync("dist/nitro.json", '{"preset":"cloudflare-pages"}');
				console.log("manifest written");
			}, 1500);
			setTimeout(() => process.exit(9), 10000);
		`);
		expect(result.status, result.stderr).toBe(0);
		expect(result.stdout).toMatch(
			/manifest written.*Output detected \(cloudflare-pages\).*post-build ran/s,
		);
	}, 20_000);

	it("rejects a manifest with an empty worker directory", () => {
		const result = runBuild(`writeFileSync("dist/nitro.json", "{}");`);
		expect(result.status).toBe(1);
		expect(result.stderr).toContain("No server output found");
	});

	it("preserves a Vite failure during the final writes", () => {
		const result = runBuild(`
			writeFileSync("dist/_worker.js/index.mjs", "export default {};");
			writeFileSync("dist/nitro.json", '{"preset":"cloudflare-pages"}');
			setTimeout(() => process.exit(3), 1800);
		`);
		expect(result.stdout).toContain("Output detected (cloudflare-pages)");
		expect(result.status).toBe(3);
	}, 10_000);
});
