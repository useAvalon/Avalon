import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

type Manifest = {
	name: string;
	private?: boolean;
	dependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
};

const fields = ["dependencies", "optionalDependencies", "devDependencies"] as const;

type Change = { path: string; contents: string };

// Only automate version bumps. New packages, peer ranges and other manifest
// changes need a maintainer to decide which release to cut.
export function planChangesets(
	paths: string[],
	read: (path: string, side: "base" | "head") => Manifest,
	pr: number,
): Change[] | null {
	const changes: Change[] = [];
	for (const path of paths) {
		if (["bun.lock", "package.json", "www/package.json"].includes(path)) continue;
		if (!/^packages\/(?:integrations\/)?[\w-]+\/package\.json$/.test(path)) return null;

		const before = read(path, "base");
		const after = read(path, "head");
		const metadata = { ...before };
		const next = { ...after };
		const updated = new Set<string>();
		for (const field of fields) {
			delete metadata[field];
			delete next[field];
			const oldVersions = before[field] ?? {};
			const newVersions = after[field] ?? {};
			const names = Object.keys(oldVersions).sort();
			if (!isDeepStrictEqual(names, Object.keys(newVersions).sort())) return null;
			if (field === "devDependencies") continue;
			for (const name of names) {
				if (oldVersions[name] !== newVersions[name]) updated.add(name);
			}
		}

		if (!isDeepStrictEqual(metadata, next)) return null;
		if (before.private || !updated.size) continue;
		const names = [...updated].map((name) => `\`${name}\``).join(", ");
		changes.push({
			path: `.changeset/dependabot-${pr}-${path.split("/").at(-2)}.md`,
			contents: `---\n"${before.name}": patch\n---\n\nUpdate ${names} in \`${before.name}\`.\n`,
		});
	}
	return changes;
}

function git(...args: string[]) {
	return execFileSync("git", args, { encoding: "utf8" }).trimEnd();
}

function changesetsForDiff(base: string, head: string, pr: number) {
	const common = git("merge-base", base, head);
	const diff = git("diff", "--no-renames", "--name-status", "-z", common, head).split("\0");
	const paths: string[] = [];
	for (let i = 0; i < diff.length - 1; i += 2) {
		if (diff[i] !== "M") return null;
		paths.push(diff[i + 1]);
	}
	return planChangesets(
		paths,
		(path, side) => JSON.parse(git("show", `${side === "base" ? common : head}:${path}`)),
		pr,
	);
}

// The expected head prevents a concurrent rebase from receiving stale changesets.
function commitChangesets(head: string, changes: Change[]) {
	const input = {
		branch: {
			repositoryNameWithOwner: process.env.GITHUB_REPOSITORY,
			branchName: process.env.GITHUB_HEAD_REF,
		},
		expectedHeadOid: head,
		message: { headline: "chore(deps): add patch changesets for runtime updates" },
		fileChanges: {
			additions: changes.map(({ path, contents }) => ({
				path,
				contents: Buffer.from(contents).toString("base64"),
			})),
		},
	};
	const query =
		"mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { url } } }";
	execFileSync("gh", ["api", "graphql", "--method", "POST", "--input", "-"], {
		input: JSON.stringify({ query, variables: { input } }),
		stdio: ["pipe", "inherit", "inherit"],
	});
}

if (import.meta.main) {
	const [base, head, number] = process.argv.slice(2);
	const changes = changesetsForDiff(base, head, Number(number));
	if (changes === null) {
		console.log("Use the regular changeset check for this diff.");
	} else if (
		process.env.GITHUB_OUTPUT &&
		process.env.GITHUB_HEAD_REF?.startsWith("dependabot/bun/")
	) {
		if (changes.length) commitChangesets(head, changes);
		console.log(`Generated ${changes.length} runtime changesets.`);
		appendFileSync(process.env.GITHUB_OUTPUT, "handled=true\n");
	} else {
		console.log(changes);
	}
}
