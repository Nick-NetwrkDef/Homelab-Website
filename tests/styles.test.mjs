// Checks on src/styles/global.css that a build can't catch.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';

const src = path.join(import.meta.dirname, '..', 'src');
const css = await readFile(path.join(src, 'styles', 'global.css'), 'utf8');
// Every stylesheet and component, which may read the tokens in scoped styles.
const allSource = (
	await Promise.all(
		(await readdir(src, { recursive: true }))
			.filter((file) => /\.(astro|css|ts)$/.test(file))
			.map((file) => readFile(path.join(src, file), 'utf8')),
	)
).join('\n');

/** The body of the first block whose prelude starts with `prelude`. */
function block(text, prelude) {
	const start = text.indexOf(prelude);
	assert.notEqual(start, -1, `found "${prelude}"`);
	const open = text.indexOf('{', start);
	let depth = 0;
	for (let i = open; i < text.length; i++) {
		if (text[i] === '{') depth++;
		else if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i);
	}
	assert.fail(`unbalanced block after "${prelude}"`);
}

/**
 * Each "--name: light-dark(<light>, <dark>)" token. Arguments are split at
 * the top-level comma, so functional colours such as rgb() also work.
 */
export function lightDarkTokens(text) {
	const tokens = [];
	for (const match of text.matchAll(/(--[\w-]+):\s*light-dark\(/g)) {
		const args = [''];
		let depth = 1;
		for (let i = match.index + match[0].length; i < text.length; i++) {
			const c = text[i];
			if (c === '(') depth++;
			else if (c === ')' && --depth === 0) break;
			if (c === ',' && depth === 1) args.push('');
			else args[args.length - 1] += c;
		}
		assert.equal(args.length, 2, `${match[1]}: light-dark() takes two colours`);
		tokens.push({ name: match[1], light: args[0].trim(), dark: args[1].trim() });
	}
	return tokens;
}

/** True if `source` reads the custom property `name` (the whole name, not a prefix). */
export function readsToken(source, name) {
	return new RegExp(`var\\(\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[,)]`).test(source);
}

/** The custom properties declared directly in a block body, as a Map. */
function declarations(body) {
	return new Map([...body.matchAll(/(--[\w-]+):\s*([^;{}]+);/g)].map(([, name, value]) => [name, value.trim()]));
}

describe('global.css', () => {
	const tokens = lightDarkTokens(css);
	const fallback = block(css, '@supports not (color: light-dark(#000, #fff))');

	it('finds the light-dark() tokens', () => {
		assert.ok(tokens.length >= 10, `found ${tokens.length} light-dark() tokens`);
		// The parser and the usage check themselves.
		assert.deepEqual(lightDarkTokens('--a: light-dark(rgb(1 2 3), oklch(0.2 0 0 / 50%));'), [
			{ name: '--a', light: 'rgb(1 2 3)', dark: 'oklch(0.2 0 0 / 50%)' },
		]);
		assert.equal(readsToken('color: var(--radius-lg);', '--radius'), false);
		assert.equal(readsToken('color: var( --radius );', '--radius'), true);
		assert.equal(readsToken('color: var(--radius, 4px);', '--radius'), true);
	});

	it('gives browsers without light-dark() the same light palette', () => {
		// The first ":root" block in the fallback, before the dark rules.
		const values = declarations(block(fallback, ':root {'));
		for (const { name, light } of tokens) assert.equal(values.get(name), light, `${name} light fallback`);
		assert.equal(values.size, tokens.length, 'no extra fallback tokens');
	});

	it('gives them the dark palette for a dark choice and for a dark system preference', () => {
		const chosen = declarations(block(fallback, ":root[data-theme='dark'] {"));
		const media = block(fallback, '@media (prefers-color-scheme: dark)');
		const system = declarations(block(media, ":root:not([data-theme='light']) {"));
		for (const [label, values] of [
			['data-theme dark', chosen],
			['prefers-color-scheme dark', system],
		]) {
			for (const { name, dark } of tokens) assert.equal(values.get(name), dark, `${name} (${label})`);
			assert.equal(values.size, tokens.length, `no extra tokens (${label})`);
		}
	});

	it('defines no unused custom properties', () => {
		// A token nobody reads misleads whoever edits it (e.g. the removed --focus-ring).
		const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');
		const defined = new Set([...strip(css).matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name));
		const source = strip(allSource);
		for (const name of defined) assert.ok(readsToken(source, name), `${name} is read somewhere in src/`);
	});
});
