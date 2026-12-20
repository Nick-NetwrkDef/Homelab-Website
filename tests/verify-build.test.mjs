// Tests for the build verifier (scripts/verify-build.mjs) and its parsers.
import assert from 'node:assert/strict';
import { appendFile, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { scanHtml } from '../scripts/lib/html.mjs';
import { parseXml, XmlError } from '../scripts/lib/xml.mjs';
import { article, createTempProject, TINY_PNG } from './helpers/temp-project.mjs';

const INDEXABLE = { SITE_INDEXABLE: 'true', SITE_ORIGIN: 'https://www.personal-website.test' };

describe('XML parser', () => {
	it('parses well-formed documents into a tree', () => {
		const root = parseXml(
			'<?xml version="1.0" encoding="UTF-8"?>\n<!-- c --><rss version="2.0"><channel><title>A &amp; B &#38; &#x26;</title>' +
				'<description><![CDATA[<b>raw</b>]]></description><item/></channel></rss>\n',
		);
		assert.equal(root.name, 'rss');
		assert.equal(root.attrs.version, '2.0');
		const channel = root.children[0];
		assert.equal(channel.children[0].text, 'A & B & &');
		assert.equal(channel.children[1].text, '<b>raw</b>');
		assert.equal(channel.children[2].name, 'item');
	});

	for (const [name, source] of [
		['mismatched tags', '<a><b></a></b>'],
		['a bare ampersand', '<a>fish & chips</a>'],
		['an undefined entity', '<a>&nbsp;</a>'],
		['a document type declaration', '<!DOCTYPE a [<!ENTITY x "y">]><a>&x;</a>'],
		['two root elements', '<a></a><b></b>'],
		['two self-closing roots', '<a/><b/>'],
		['text outside the root', '<a></a>text'],
		['an unclosed element', '<a><b></b>'],
		['a duplicate attribute', '<a x="1" x="2"/>'],
		['an unquoted attribute', '<a x=1/>'],
		['"--" inside a comment', '<a><!-- a -- b --></a>'],
		['a late XML declaration', '<a/><?xml version="1.0"?>'],
		['an empty document', '  '],
	]) {
		it(`rejects ${name}`, () => assert.throws(() => parseXml(source), XmlError));
	}
});

describe('HTML scanner', () => {
	it('lists start tags with decoded attributes and raw text', () => {
		const { doctype, tags, problems } = scanHtml(
			'<!doctype html><html lang="en"><!-- <script>no</script> --><head><title>T &amp; U</title>' +
				'<script src="/a.js"></script><script>var x = "<p>";</script></head>' +
				'<body><a href="/x/?a=1&amp;b=2" data-flag>link</a><img alt="" src=/i.png></body></html>',
		);
		assert.equal(doctype, 'html');
		assert.deepEqual(problems, []);
		assert.deepEqual(
			tags.map((t) => t.name),
			['html', 'head', 'title', 'script', 'script', 'body', 'a', 'img'],
		);
		assert.equal(tags[2].text, 'T &amp; U');
		assert.equal(tags[4].text, 'var x = "<p>";');
		assert.equal(tags[6].attrs.get('href'), '/x/?a=1&b=2');
		assert.equal(tags[6].attrs.get('data-flag'), '');
		assert.equal(tags[7].attrs.get('src'), '/i.png');
	});

	it('reports duplicate attributes', () => {
		assert.match(scanHtml('<p id="a" id="b"></p>').problems[0], /duplicate attribute "id"/);
	});

	it('scans the markup after an empty comment ("<!-->" and "<!--->")', () => {
		// Browsers end these comments at once, so what follows is live markup.
		const { tags, problems } = scanHtml('<main><!--><script>a()</script><!---><img src="https://t.invalid/x.gif"><!-- end --></main>');
		assert.deepEqual(problems, []);
		assert.deepEqual(
			tags.map((t) => t.name),
			['main', 'script', 'img'],
		);
	});

	it('ends a comment at "--!>" as browsers do', () => {
		const { tags, problems } = scanHtml('<main><!-- a --!><script>b()</script><!-- c --></main>');
		assert.deepEqual(problems, []);
		assert.deepEqual(
			tags.map((t) => t.name),
			['main', 'script'],
		);
	});
});

describe('build verifier', () => {
	let project;
	let build;
	const verify = (args = [], env = INDEXABLE) =>
		project.run(process.execPath, ['scripts/verify-build.mjs', project.dir, ...args], env);

	before(async () => {
		project = await createTempProject({
			files: {
				'src/content/blog/verified-article/index.md': article(
					{ title: 'Verified article', description: 'An article for the verifier.', draft: false, pubDate: '2020-01-01' },
					'## First section\n\nSee [about](/about/), [the section](#first-section) and [the archive](/blog/).\n\n' +
						'![A one-pixel image](./pixel.png)\n',
				),
				'src/content/blog/verified-article/pixel.png': TINY_PNG,
				// A valid moved-article redirect.
				'public/_redirects': '# Moved articles\n/blog/old-article/ /blog/verified-article/ 301\n',
			},
		});
		build = await project.run('npm', ['run', 'build'], INDEXABLE);
	});
	after(() => project?.cleanup());

	it('passes a correct indexable build', async () => {
		assert.equal(build.code, 0, build.output);
		const result = await verify();
		assert.equal(result.code, 0, result.output);
		assert.match(result.output, /Build verification passed \(indexable build for https:\/\/www\.personal-website\.test\): \d+ pages, 1 articles/);
	});

	it('fails when verified with different build-mode settings', async () => {
		const result = await verify([], {});
		assert.equal(result.code, 1);
		assert.match(result.output, /robots meta is "?null"?, expected "noindex, nofollow"/);
		assert.match(result.output, /nonproduction builds must not contain a sitemap/);
		assert.match(result.output, /robots\.txt: does not match the nonproduction policy/);
	});

	it('fails a release verification while placeholders remain', async () => {
		// The site has no placeholders left, so plant both markers, then restore
		// the page for the tests that follow.
		const file = path.join(project.dir, 'dist', 'index.html');
		const original = await readFile(file, 'utf8');
		await writeFile(file, original.replace('</main>', '<div data-placeholder>x</div><p data-preview-notice>x</p></main>'));
		try {
			const result = await verify(['--release']);
			assert.equal(result.code, 1);
			assert.match(result.output, /reserved test domain/);
			assert.match(result.output, /index\.html: placeholder content remains/);
			assert.match(result.output, /placeholder preview notice remains/);
		} finally {
			await writeFile(file, original);
		}
	});

	it('detects unsafe, broken and leaked output', async () => {
		const dist = (file) => path.join(project.dir, 'dist', file);
		const edit = async (file, from, to) => {
			const text = await readFile(dist(file), 'utf8');
			assert.ok(text.includes(from), `${file} contains ${from}`);
			await writeFile(dist(file), text.replace(from, to));
		};
		await edit('index.html', '</main>', '<script>alert(1)</script><a href="/missing/">x</a><a href="/about">y</a></main>');
		await edit('about/index.html', '<main', '<main style="color:red"');
		await edit('about/index.html', '</main>', '<!--><script>hidden()</script><!-- --></main>');
		await edit('projects/index.html', '</main>', '<img src="https://tracker.invalid/p.gif" alt=""><a href="/about/#nowhere">z</a></main>');
		await edit('blog/index.html', '</main>', '<p onclick="x()">LEAKCHECK-PLANTED</p></main>');
		await mkdir(dist('blog/leaked-draft'), { recursive: true });
		await writeFile(dist('blog/leaked-draft/index.html'), await readFile(dist('blog/verified-article/index.html')));
		await writeFile(dist('_astro/app.js.map'), '{}');
		await writeFile(dist('notes.md'), '# private notes');
		await mkdir(dist('config'), { recursive: true });
		await writeFile(dist('config/package.json'), '{}');
		await writeFile(dist('wrangler.jsonc'), '{}');
		await appendFile(dist('rss.xml'), '<extra/>');
		await edit('_headers', "script-src 'self'", "script-src 'self' 'unsafe-inline'");
		await edit('_headers', "style-src 'self'", "style-src 'self' 'UNSAFE-INLINE' https://*");
		await edit('_headers', "img-src 'self'", "img-src 'self' *.com");
		await appendFile(dist('_headers'), '\n/blog/*\n  ! Content-Security-Policy\n');
		await appendFile(
			dist('_redirects'),
			'/blog/temporary/ /blog/verified-article/ 302\n/old/* /blog/ 301\nhttps://elsewhere.invalid/ /blog/ 301\n' +
				'/about/ /blog/ 301\n/blog/gone/ /blog/missing/ 301\n',
		);
		await edit('blog/verified-article/index.html', '</main>', '<p>Updated <time datetime="2999-01-01">later</time></p></main>');
		await edit('blog/verified-article/index.html', '</main>', '<!-- a --!><img src="https://bang.invalid/b.gif" alt=""></main>');
		await edit('_headers', "base-uri 'none'", "base-uri 'none'; base-uri *");
		await appendFile(
			dist('_headers'),
			"  Referrer-Policy: unsafe-url\n  Content-Security-Policy: default-src 'self'\n  Content-Security-Policy: img-src 'self'\n" +
				'/*\n  X-Frame-Options: SAMEORIGIN\n',
		);
		await appendFile(
			dist('_redirects'),
			'/blog/old-article /blog/verified-article/ 301\n/blog/old-article/index.html /blog/verified-article/ 301\n' +
				'/blog/old.png /blog/ 301\n/about /blog/ 301\n/blog/gone-too/ /blog 301\n',
		);

		const result = await verify();
		assert.equal(result.code, 1);
		for (const expected of [
			/index\.html: inline <script>/,
			/index\.html: broken internal link: \/missing\//,
			/index\.html: internal link without the trailing slash: \/about/,
			/about\/index\.html: inline style attribute on <main>/,
			/about\/index\.html: inline <script>/,
			/projects\/index\.html: third-party or wrong-origin URL https:\/\/tracker\.invalid\/p\.gif/,
			/projects\/index\.html: fragment target #nowhere does not exist/,
			/blog\/index\.html: event-handler attribute onclick/,
			/blog\/index\.html: contains a test leak marker/,
			/blog\/leaked-draft\/index\.html: article page is not listed in \/blog\//,
			/rss\.xml: not well-formed XML/,
			/_astro\/app\.js\.map: not a publishable file type/,
			/notes\.md: not a publishable file type/,
			/config\/package\.json: not a publishable file type/,
			/wrangler\.jsonc: not a publishable file type/,
			/_headers: CSP script-src allows 'unsafe-inline'/,
			/_headers: CSP style-src allows 'UNSAFE-INLINE'/,
			/_headers: CSP style-src allows the broad source https:\/\/\*/,
			/_headers: CSP img-src allows the broad source \*\.com/,
			/_headers: line \d+: removes the security header content-security-policy/,
			/_redirects: line 3: status must be 301 or 308/,
			/_redirects: line 4: source must be a static path/,
			/_redirects: line 5: source must be a path on this site/,
			/_redirects: line 6: \/about\/ is still a page in this build/,
			/_redirects: line 7: target \/blog\/missing\/ is not a page in this build/,
			/blog\/verified-article\/index\.html: date in the future: 2999-01-01/,
			/blog\/verified-article\/index\.html: third-party or wrong-origin URL https:\/\/bang\.invalid\/b\.gif/,
			/_headers: CSP repeats base-uri; browsers use only the first/,
			/_headers: line \d+: sets the security header referrer-policy outside the "\/\*" rule/,
			/_headers: line \d+: sets the security header content-security-policy outside the "\/\*" rule/,
			/_headers: line \d+: sets content-security-policy twice in one rule/,
			/_headers: line \d+: the URL pattern \/\* appears twice; merge the rules/,
			/_redirects: line 10: source must be a page URL .*, not a file: \/blog\/old\.png/,
			/_redirects: line 11: \/about is still a page in this build/,
			/_redirects: line 12: target must end with "\/": \/blog/,
		]) {
			assert.match(result.output, expected);
		}
		// The slashless and index.html forms of a moved URL are valid.
		assert.doesNotMatch(result.output, /_redirects: line (2|8|9):/);
	});
});
