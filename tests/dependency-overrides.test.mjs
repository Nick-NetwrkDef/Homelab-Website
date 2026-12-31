// Behavioral regression checks for the scoped security overrides.
// These intentionally exercise the transitives used by Astro and Miniflare.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { optimize } from 'svgo';

test('SVGO still handles CSS selectors with the patched ESM selector/parser stack', () => {
	const input = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><style>g > rect.accent{fill:#123456} g > rect.other {stroke:#654321}</style><g><rect class="accent" width="8" height="8"/><rect class="other" x="8" width="8" height="8"/></g></svg>';
	const result = optimize(input, { plugins: ['inlineStyles', 'minifyStyles', 'removeDeprecatedAttrs'] });
	// The same output as the original SVGO/selector stack for this fixture:
	// selectors match the intended elements and the inline declarations survive.
	assert.equal(result.data, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><g><rect width="8" height="8" style="fill:#123456"/><rect x="8" width="8" height="8" style="stroke:#654321"/></g></svg>');
});

test('Miniflare-resolved patched ws still performs a WebSocket exchange', { timeout: 5000 }, async () => {
	const require = createRequire(import.meta.url);
	const wranglerRequire = createRequire(require.resolve('wrangler/package.json'));
	const miniflareRequire = createRequire(wranglerRequire.resolve('miniflare'));
	const WebSocket = miniflareRequire('ws');
	const server = new WebSocket.Server({ host: '127.0.0.1', port: 0 });
	let client;
	try {
		await once(server, 'listening');
		server.on('connection', (socket) => {
			socket.on('message', (data, binary) => socket.send(data, { binary }));
		});
		client = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
		await once(client, 'open');
		const received = once(client, 'message');
		client.send('security override compatibility');
		const [data, binary] = await received;
		assert.equal(binary, false);
		assert.equal(data.toString(), 'security override compatibility');
	} finally {
		client?.terminate();
		for (const socket of server.clients) socket.terminate();
		await new Promise((resolve) => server.close(resolve));
	}
});
