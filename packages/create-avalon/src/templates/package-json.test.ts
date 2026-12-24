import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ProjectConfig } from "../types";
import { generatePackageJson } from "./package-json";

const PACKAGES_DIR = join(import.meta.dirname, "..", "..", "..");

function workspaceVersion(relDir: string): string {
	const pkg = JSON.parse(readFileSync(join(PACKAGES_DIR, relDir, "package.json"), "utf-8"));
	return pkg.version as string;
}

const OWN_VERSION = workspaceVersion("create-avalon");

/** True when `^x.y.z` admits `version` (0.x carets stay within the minor). */
function caretAdmits(range: string, version: string): boolean {
	const [rMaj, rMin, rPat] = range.slice(1).split(".").map(Number);
	const [vMaj, vMin, vPat] = version.split(".").map(Number);
	if (rMaj !== vMaj) return false;
	if (rMaj === 0) return rMin === vMin && (vPat ?? 0) >= (rPat ?? 0);
	return (vMin ?? 0) > (rMin ?? 0) || (vMin === rMin && (vPat ?? 0) >= (rPat ?? 0));
}

describe("generatePackageJson", () => {
	const baseConfig: ProjectConfig = {
		projectName: "my-app",
		core: "preact",
		integrations: [],
		styling: "css-modules",
		plugins: [],
		middleware: "h3",
		deploy: "none",
	};

	it("sets name, type, and private fields", () => {
		const pkg = JSON.parse(generatePackageJson(baseConfig));
		expect(pkg.name).toBe("my-app");
		expect(pkg.type).toBe("module");
		expect(pkg.private).toBe(true);
	});

	it("always includes @useavalon/avalon as dependency", () => {
		const pkg = JSON.parse(generatePackageJson(baseConfig));
		expect(pkg.dependencies["@useavalon/avalon"]).toBe(`^${OWN_VERSION}`);
	});

	it("always includes rehype-highlight for MDX code blocks", () => {
		const pkg = JSON.parse(generatePackageJson(baseConfig));
		expect(pkg.dependencies["rehype-highlight"]).toBe("^7.0.2");
	});

	it("includes preview script for node_server by default", () => {
		const pkg = JSON.parse(generatePackageJson({ ...baseConfig, packageManager: "bun" }));
		expect(pkg.scripts.dev).toBe("bunx --bun vite dev");
		expect(pkg.scripts.build).toBe("node build.mjs");
		expect(pkg.scripts.preview).toBe("node .output/server/index.mjs");
	});

	it("uses vite scripts when the installer is npm", () => {
		const pkg = JSON.parse(generatePackageJson({ ...baseConfig, packageManager: "npm" }));
		expect(pkg.scripts.dev).toBe("vite dev");
		expect(pkg.scripts.preview).toBe("node .output/server/index.mjs");
		expect(pkg.packageManager).toBeUndefined();
	});

	it("pins Corepack to the detected Yarn Berry version", () => {
		const pkg = JSON.parse(
			generatePackageJson({
				...baseConfig,
				packageManager: "yarn",
				packageManagerVersion: "4.5.0",
			}),
		);
		expect(pkg.packageManager).toBe("yarn@4.5.0");
	});

	it("uses wrangler pages scripts when deploy is cloudflare", () => {
		const pkg = JSON.parse(
			generatePackageJson({
				...baseConfig,
				projectName: "Cool App",
				deploy: "cloudflare",
				packageManager: "bun",
			}),
		);
		expect(pkg.scripts.preview).toBe("bunx wrangler@4 pages dev dist");
		expect(pkg.scripts.deploy).toBe("bunx wrangler@4 pages deploy --project-name=cool-app");
		const npm = JSON.parse(
			generatePackageJson({
				...baseConfig,
				projectName: "Cool App",
				deploy: "cloudflare",
				packageManager: "npm",
			}),
		);
		expect(npm.scripts.preview).toBe("npx wrangler@4 pages dev dist");
		expect(npm.scripts.deploy).toBe("npx wrangler@4 pages deploy --project-name=cool-app");
	});

	it("uses netlify dev for preview when deploy is netlify", () => {
		const pkg = JSON.parse(
			generatePackageJson({ ...baseConfig, deploy: "netlify", packageManager: "bun" }),
		);
		expect(pkg.scripts.preview).toBe("bunx netlify-cli@22 dev --offline");
		const npm = JSON.parse(
			generatePackageJson({ ...baseConfig, deploy: "netlify", packageManager: "npm" }),
		);
		expect(npm.scripts.preview).toBe("npx netlify-cli@22 dev --offline");
	});

	it("pins vite, typescript, nitro, and vite-imagetools to versions tested with this release", () => {
		const pkg = JSON.parse(generatePackageJson(baseConfig));
		expect(pkg.devDependencies.vite).toBe("~8.3.2");
		expect(pkg.devDependencies.typescript).toBe("^5.0.0");
		expect(pkg.devDependencies.nitro).toBe("3.0.260903-beta");
		expect(pkg.devDependencies["vite-imagetools"]).toBe("^11.0.0");
		expect(pkg.devDependencies["@types/node"]).toBe("^22.0.0");
	});

	it("adds hono dependency when hono middleware selected", () => {
		const config: ProjectConfig = { ...baseConfig, middleware: "hono" };
		const pkg = JSON.parse(generatePackageJson(config));
		expect(pkg.dependencies.hono).toBe("^4.13.0");
	});

	it("adds elysia dependency when elysia middleware selected", () => {
		const config: ProjectConfig = { ...baseConfig, middleware: "elysia" };
		const pkg = JSON.parse(generatePackageJson(config));
		expect(pkg.dependencies.elysia).toBe("^1.4.0");
	});

	it("does not add extra middleware dep for h3 (included via nitro)", () => {
		const pkg = JSON.parse(generatePackageJson(baseConfig));
		expect(pkg.dependencies.h3).toBeUndefined();
		expect(pkg.dependencies.hono).toBeUndefined();
		expect(pkg.dependencies.elysia).toBeUndefined();
	});

	it("adds tailwindcss devDependencies when tailwind styling selected", () => {
		const config: ProjectConfig = { ...baseConfig, styling: "tailwind" };
		const pkg = JSON.parse(generatePackageJson(config));
		expect(pkg.devDependencies.tailwindcss).toBe("~4.3.2");
		expect(pkg.devDependencies["@tailwindcss/vite"]).toBe("~4.3.2");
	});

	it("adds tailwindcss and @shadcn/ui when shadcn styling selected", () => {
		const config: ProjectConfig = { ...baseConfig, styling: "shadcn" };
		const pkg = JSON.parse(generatePackageJson(config));
		expect(pkg.devDependencies.tailwindcss).toBe("~4.3.2");
		expect(pkg.devDependencies["@tailwindcss/vite"]).toBe("~4.3.2");
		expect(pkg.dependencies["@shadcn/ui"]).toBe("0.0.4");
	});

	it("does not add tailwind deps for css-modules styling", () => {
		const pkg = JSON.parse(generatePackageJson(baseConfig));
		expect(pkg.devDependencies.tailwindcss).toBeUndefined();
		expect(pkg.dependencies["@shadcn/ui"]).toBeUndefined();
	});

	it("maps selected integrations to @useavalon/* packages", () => {
		const config: ProjectConfig = {
			...baseConfig,
			integrations: ["react", "vue"],
		};
		const pkg = JSON.parse(generatePackageJson(config));
		expect(pkg.dependencies["@useavalon/react"]).toBe("^0.1.14");
		expect(pkg.dependencies["@useavalon/vue"]).toBe("^0.1.14");
		// Framework runtimes are peer deps of the @useavalon/* wrappers, so the
		// scaffolded app must install them directly.
		expect(pkg.dependencies.react).toBe("~19.2.7");
		expect(pkg.dependencies["react-dom"]).toBe("~19.2.7");
		expect(pkg.dependencies.vue).toBe("^3.4.0");
	});

	it("adds Lit SSR peer packages when lit integration selected", () => {
		const config: ProjectConfig = { ...baseConfig, integrations: ["lit"] };
		const pkg = JSON.parse(generatePackageJson(config));
		expect(pkg.dependencies.lit).toBe("^3.0.0");
		expect(pkg.dependencies["@lit-labs/ssr"]).toBe("^4.0.0");
		expect(pkg.dependencies["@lit-labs/ssr-client"]).toBe("^1.0.0");
		expect(pkg.dependencies["@lit-labs/ssr-dom-shim"]).toBe("^1.0.0");
	});

	it("always installs the core engine integration and runtime", () => {
		const pkg = JSON.parse(generatePackageJson(baseConfig));
		expect(pkg.dependencies["@useavalon/preact"]).toBe(`^${OWN_VERSION}`);
		expect(pkg.dependencies.preact).toMatch(/^\d+\.\d+\.\d+$/);
		expect(pkg.dependencies["preact-render-to-string"]).toMatch(/^\d+\.\d+\.\d+$/);
		expect(pkg.dependencies.react).toBeUndefined();
		expect(pkg.dependencies.vue).toBeUndefined();
	});

	it("includes @useavalon/agent-optimization when plugin selected", () => {
		const config: ProjectConfig = {
			...baseConfig,
			plugins: ["agent-optimization"],
		};
		const pkg = JSON.parse(generatePackageJson(config));
		expect(pkg.dependencies["@useavalon/agent-optimization"]).toBe("^0.2.6");
	});

	it("does not include @useavalon/agent-optimization when plugin not selected", () => {
		const pkg = JSON.parse(generatePackageJson(baseConfig));
		expect(pkg.dependencies["@useavalon/agent-optimization"]).toBeUndefined();
	});

	it("includes @useavalon/seo when seo plugin selected", () => {
		const config: ProjectConfig = {
			...baseConfig,
			plugins: ["seo"],
		};
		const pkg = JSON.parse(generatePackageJson(config));
		expect(pkg.dependencies["@useavalon/seo"]).toBe(`^${OWN_VERSION}`);
	});

	it("does not include @useavalon/seo when plugin not selected", () => {
		const pkg = JSON.parse(generatePackageJson(baseConfig));
		expect(pkg.dependencies["@useavalon/seo"]).toBeUndefined();
	});

	it("returns valid JSON with 2-space indent", () => {
		const result = generatePackageJson(baseConfig);
		expect(() => JSON.parse(result)).not.toThrow();
		// Verify 2-space indentation
		expect(result).toContain('  "name"');
	});

	it("never writes latest, for any combination of options", () => {
		const pkg = JSON.parse(
			generatePackageJson({
				...baseConfig,
				core: "react",
				integrations: ["preact", "react", "vue", "svelte", "solid", "lit", "qwik"],
				styling: "shadcn",
				plugins: ["seo", "agent-optimization"],
				middleware: "hono",
			}),
		);
		const all = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>;
		expect(Object.entries(all).filter(([, v]) => v === "latest" || v === "*")).toEqual([]);
	});

	it("pins @useavalon packages to ranges that admit the workspace versions", () => {
		const pkg = JSON.parse(
			generatePackageJson({
				...baseConfig,
				integrations: ["preact", "react", "vue", "svelte", "solid", "lit", "qwik"],
				plugins: ["seo", "agent-optimization"],
			}),
		);
		const dirs: Record<string, string> = {
			"@useavalon/avalon": "avalon",
			"@useavalon/seo": "seo",
			"@useavalon/agent-optimization": "agent-optimization",
			"@useavalon/preact": "integrations/preact",
			"@useavalon/react": "integrations/react",
			"@useavalon/vue": "integrations/vue",
			"@useavalon/svelte": "integrations/svelte",
			"@useavalon/solid": "integrations/solid",
			"@useavalon/lit": "integrations/lit",
			"@useavalon/qwik": "integrations/qwik",
		};
		for (const [name, dir] of Object.entries(dirs)) {
			const range = pkg.dependencies[name] as string;
			const version = workspaceVersion(dir);
			expect({ name, range, admits: caretAdmits(range, version) }).toEqual({
				name,
				range,
				admits: true,
			});
		}
	});

	it("installs the same Preact as @useavalon/avalon, so the app has one copy", () => {
		const avalon = JSON.parse(
			readFileSync(join(PACKAGES_DIR, "avalon", "package.json"), "utf-8"),
		) as { dependencies: Record<string, string> };
		const pkg = JSON.parse(generatePackageJson(baseConfig));
		expect(pkg.dependencies.preact).toBe(avalon.dependencies.preact);
		expect(pkg.dependencies["preact-render-to-string"]).toBe(
			avalon.dependencies["preact-render-to-string"],
		);
	});
});
