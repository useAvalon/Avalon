import { describe, expect, it } from "vitest";
import { planChangesets } from "./dependabot-changesets.ts";

const avalon = "packages/avalon/package.json";
const lit = "packages/integrations/lit/package.json";
const cli = "packages/create-avalon/package.json";

describe("Dependabot changesets", () => {
	it("creates one patch per public runtime update in a grouped Bun PR", () => {
		const changes = planChangesets(
			["bun.lock", "package.json", "www/package.json", avalon, lit, cli],
			(path, side) => {
				const version = side === "base" ? "1.0.0" : "1.1.0";
				if (path === avalon) {
					return { name: "@useavalon/avalon", dependencies: { preact: version, h3: version } };
				}
				if (path === lit) {
					return { name: "@useavalon/lit", optionalDependencies: { babel: version } };
				}
				return { name: "create-avalon", devDependencies: { vitest: version } };
			},
			182,
		);
		expect(changes).toEqual([
			{
				path: ".changeset/dependabot-182-avalon.md",
				contents: expect.stringContaining('"@useavalon/avalon": patch'),
			},
			{
				path: ".changeset/dependabot-182-lit.md",
				contents: expect.stringContaining('"@useavalon/lit": patch'),
			},
		]);
		expect(changes?.[0].contents).toContain("`h3`, `preact`");
	});

	it("leaves dev-only and private updates out of the release", () => {
		expect(
			planChangesets(
				[cli, avalon],
				(path, side) => {
					if (path === cli) return { name: "create-avalon", devDependencies: { vitest: side } };
					return { name: "private", private: true, dependencies: { preact: side } };
				},
				182,
			),
		).toEqual([]);
	});

	it.each(["packages/avalon/src/index.ts", ".changeset/manual.md", "packages/avalon/README.md"])(
		"uses the regular check when the diff includes %s",
		(path) => {
			expect(
				planChangesets(
					[avalon, path],
					(_, side) => ({
						name: "@useavalon/avalon",
						dependencies: { preact: side },
					}),
					182,
				),
			).toBeNull();
		},
	);

	it.each([
		{ peerDependencies: { vite: "^9" } },
		{ dependencies: { extra: "^1" } },
		{ main: "other.js" },
	])("requires review for other manifest changes (%j)", (change) => {
		expect(
			planChangesets(
				[avalon],
				(_, side) => ({
					name: "@useavalon/avalon",
					...(side === "head" ? change : {}),
				}),
				182,
			),
		).toBeNull();
	});
});
