// Builds this site in an isolated temporary copy, so tests can add fixture
// content without touching src/content/ or the real build caches.
//
// The copy gets its own node_modules directory whose entries are symlinks to
// the repository's installed packages, so Astro's and Vite's caches (which
// live under node_modules/) are private to the copy. Call cleanup() when done.
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const repoRoot = path.resolve(import.meta.dirname, '..', '..');
const CACHE_DIRS = new Set(['.astro', '.vite', '.cache']);
const COPY = ['.nvmrc', 'astro.config.mjs', 'site.config.mjs', 'wrangler.jsonc', 'wrangler.preview.jsonc', 'package.json', 'tsconfig.json', 'public', 'src', 'scripts'];

/**
 * @param {object} options
 * @param {Record<string, string | Buffer>} [options.files] Paths relative to
 *   the project root (e.g. "src/content/blog/x.md") mapped to contents.
 * @param {boolean} [options.keepContent] Keep the repository's real articles.
 */
export async function createTempProject({ files = {}, keepContent = false } = {}) {
	const dir = await mkdtemp(path.join(tmpdir(), 'personal-website-test-'));
	const modules = path.join(dir, 'node_modules');
	try {
		for (const item of COPY) {
			await cp(path.join(repoRoot, item), path.join(dir, item), { recursive: true });
		}
		if (!keepContent) {
			const blog = path.join(dir, 'src/content/blog');
			await rm(blog, { recursive: true, force: true });
			await mkdir(blog, { recursive: true });
		}
		await mkdir(modules);
		for (const entry of await readdir(path.join(repoRoot, 'node_modules'))) {
			if (CACHE_DIRS.has(entry)) continue;
			await symlink(path.join(repoRoot, 'node_modules', entry), path.join(modules, entry));
		}
		await writeFiles(dir, files);
	} catch (error) {
		// A failed setup must not leave a half-built copy behind.
		await rm(dir, { recursive: true, force: true });
		throw error;
	}
	return {
		dir,
		/** Writes or replaces files in the copy ({ relativePath: contents }). */
		write: (more) => writeFiles(dir, more),
		/** Runs a command in the copy; resolves with { code, output }. */
		run: (command, args, env = {}) => run(command, args, dir, env),
		/** Runs `astro <args>` in the copy. */
		astro: (args, env = {}) =>
			run(process.execPath, [path.join(modules, 'astro', 'bin', 'astro.mjs'), ...args], dir, env),
		read: (file) => readFile(path.join(dir, file), 'utf8'),
		exists: (file) =>
			readFile(path.join(dir, file)).then(
				() => true,
				() => false,
			),
		/** Every file under dist/, with its contents as a latin1 string. */
		distFiles: async () => {
			const out = [];
			for (const file of await walk(path.join(dir, 'dist'))) {
				out.push({ file: path.relative(path.join(dir, 'dist'), file), text: (await readFile(file)).toString('latin1') });
			}
			return out;
		},
		cleanup: () => rm(dir, { recursive: true, force: true }),
	};
}

async function writeFiles(dir, files) {
	for (const [file, contents] of Object.entries(files)) {
		const target = path.join(dir, file);
		await mkdir(path.dirname(target), { recursive: true });
		await writeFile(target, contents);
	}
}

async function walk(dir) {
	const files = [];
	for (const entry of await readdir(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) files.push(...(await walk(full)));
		else files.push(full);
	}
	return files;
}

function run(command, args, cwd, env) {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			cwd,
			env: childEnv(env),
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		let output = '';
		child.stdout.on('data', (chunk) => (output += chunk));
		child.stderr.on('data', (chunk) => (output += chunk));
		child.on('error', reject);
		child.on('close', (code) => resolve({ code, output }));
	});
}

/**
 * Environment for child processes: telemetry off, and without the variable
 * that makes Astro treat the process as an agent session (which would
 * background dev servers). Build-mode variables from the caller's shell are
 * dropped, so each test gets exactly the mode it asks for.
 */
export function childEnv(extra = {}) {
	const env = { ...process.env };
	delete env.CLAUDECODE;
	delete env.SITE_INDEXABLE;
	delete env.SITE_ORIGIN;
	delete env.SITE_PREVIEW_BUILD;
	delete env.WORKERS_CI;
	delete env.WORKERS_CI_BRANCH;
	return { ...env, ASTRO_TELEMETRY_DISABLED: '1', ...extra };
}

/** Markdown article with frontmatter built from an object (values JSON-encoded). */
export function article(frontmatter, body = 'Fixture body.') {
	const lines = Object.entries(frontmatter).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
	return `---\n${lines.join('\n')}\n---\n\n${body}\n`;
}

/** A valid 1x1 PNG, for image fixtures. */
export const TINY_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
	'base64',
);
