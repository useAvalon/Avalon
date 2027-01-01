/**
 * Production build wrapper.
 *
 * Vite/Nitro leaves open handles after the build completes, preventing
 * the Node process from exiting. This wrapper detects when the build
 * output is ready, kills the entire process group, then runs post-build.
 */

import { spawn, execSync } from 'node:child_process';
import { existsSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const CWD = process.cwd();
const NITRO_JSON = join(CWD, '.netlify', 'functions-internal', 'nitro.json');
const SERVER_MJS = join(CWD, '.netlify', 'functions-internal', 'server', 'server.mjs');
const OUTPUT_SSR = join(CWD, '.output', 'server', '_ssr', 'ssr.mjs');
const CF_WORKER = join(CWD, 'dist', '_worker.js');
const CF_NITRO_JSON = join(CWD, 'dist', 'nitro.json');

// The worker can appear during the client build. Nitro writes its manifest after SSR.
function isCloudflareWorkerReady() {
	if (!existsSync(CF_NITRO_JSON)) return false;
	try {
		const st = statSync(CF_WORKER);
		if (st.isFile()) return true;
		if (st.isDirectory()) {
			return existsSync(join(CF_WORKER, 'index.js')) || existsSync(join(CF_WORKER, 'index.mjs'));
		}
	} catch {
		return false;
	}
	return false;
}

function detectReadyOutput() {
	if (isCloudflareWorkerReady()) return 'cloudflare-pages';
	if (existsSync(NITRO_JSON) && existsSync(SERVER_MJS)) return 'netlify';
	if (existsSync(OUTPUT_SSR)) return 'node-server';
	return null;
}

console.log('[build] Starting vite build...');

// Clean stale output dirs
for (const dir of ['.netlify', '.output', 'netlify', 'dist']) {
	const full = join(CWD, dir);
	if (existsSync(full)) {
		rmSync(full, { recursive: true, force: true });
		console.log(`[build] Cleaned stale ${dir}/`);
	}
}

// Spawn vite build in its own process group so we can kill the whole tree.
// On Linux (CI), { detached: true } puts it in a new process group.
const child = spawn('bunx', ['--bun', 'vite', 'build'], {
	cwd: CWD,
	stdio: 'inherit',
	detached: true,
});

const childPid = child.pid;
let done = false;
let viteExitCode = 0;

function killTree() {
	try {
		// Kill the entire process group (negative PID on Linux)
		process.kill(-childPid, 'SIGKILL');
	} catch {
		// Already dead or not a group leader
	}
	try {
		child.kill('SIGKILL');
	} catch {
		// Already dead
	}
}

function finish(stopVite = false) {
	if (done) return;
	done = true;
	clearInterval(poll);
	clearTimeout(absoluteTimeout);

	if (stopVite) killTree();

	setTimeout(() => {
		console.log('[build] Running post-build...');
		try {
			execSync('node post-build.mjs', { cwd: CWD, stdio: 'inherit', timeout: 120_000 });
		} catch (err) {
			console.error('[build] post-build failed:', err.message);
			process.exit(1);
		}

		const V1_SERVER = join(CWD, '.netlify', 'v1', 'functions', 'server', 'server.mjs');
		const cloudflareReady = isCloudflareWorkerReady();
		const ok =
			cloudflareReady ||
			existsSync(V1_SERVER) ||
			existsSync(SERVER_MJS) ||
			existsSync(OUTPUT_SSR);
		if (cloudflareReady) console.log('[build] ✅ Cloudflare worker found (dist/_worker.js)');
		else if (existsSync(V1_SERVER)) console.log('[build] ✅ Server function found (v1 API)');
		else if (existsSync(SERVER_MJS)) console.log('[build] ✅ Server function found (legacy)');
		else if (existsSync(OUTPUT_SSR)) console.log('[build] ✅ SSR bundle found');
		else console.error('[build] ❌ No server output found');

		if (!ok) process.exit(1);
		console.log('[build] ✅ Complete');
		process.exit(viteExitCode);
	}, 500);
}

child.on('exit', (code) => {
	// A natural exit during the final writes must preserve Vite's exit code.
	if (done) return;
	console.log(`[build] vite build exited with code ${code}`);
	viteExitCode = code ?? 1;
	finish();
});

child.on('error', err => {
	console.error('[build] spawn error:', err);
	process.exit(1);
});

const poll = setInterval(() => {
	const kind = detectReadyOutput();
	if (!kind) return;
	console.log(`[build] Output detected (${kind}), waiting 3s for final writes...`);
	clearInterval(poll);
	setTimeout(() => finish(true), 3_000);
}, 1_000);

const absoluteTimeout = setTimeout(() => {
	console.error('[build] Timeout — killing build');
	finish(true);
}, 240_000);
