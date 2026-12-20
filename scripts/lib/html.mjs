// Minimal HTML tokenizer for checking the pages this site generates.
// Standard library only.
//
// This is not a validating HTML parser. It reads the machine-generated output
// of Astro well enough to list start tags with their attributes and the
// contents of raw-text elements (script, style), which is what
// scripts/verify-build.mjs needs. It skips comments and treats the contents of
// script, style, textarea and title as text, as browsers do.

const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const ATTRIBUTE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const COMMENT_END = /--!?>/g; // See the comment handling in scanHtml.

/**
 * @typedef {{ name: string, attrs: Map<string, string>, text?: string, offset: number }} HtmlTag
 */

/**
 * Lists the start tags in a document, in order. Raw-text elements get a
 * `text` property with their contents.
 * @param {string} html
 * @returns {{ doctype: string | undefined, tags: HtmlTag[], problems: string[] }}
 */
export function scanHtml(html) {
	const tags = [];
	const problems = [];
	let doctype;
	let i = 0;
	while (i < html.length) {
		const lt = html.indexOf('<', i);
		if (lt === -1) break;
		if (html.startsWith('<!--', lt)) {
			// "<!-->" and "<!--->" are complete (empty) comments in HTML; what
			// follows them is live markup, so it must be scanned.
			if (html.startsWith('<!-->', lt) || html.startsWith('<!--->', lt)) {
				i = html.indexOf('>', lt + 4) + 1;
				continue;
			}
			// A comment ends at "-->" or, as browsers also accept, "--!>"
			// (an incorrectly closed comment); whichever comes first.
			COMMENT_END.lastIndex = lt + 4;
			const end = COMMENT_END.exec(html);
			if (!end) {
				problems.push('unterminated comment');
				break;
			}
			i = end.index + end[0].length;
			continue;
		}
		if (html.startsWith('<!', lt)) {
			const end = html.indexOf('>', lt);
			if (end === -1) break;
			const decl = html.slice(lt + 2, end);
			if (/^doctype\s/i.test(decl)) doctype ??= decl.slice(8).trim();
			i = end + 1;
			continue;
		}
		const match = /^<([A-Za-z][A-Za-z0-9-]*)/.exec(html.slice(lt, lt + 64));
		if (!match) {
			i = lt + 1; // An end tag, or a "<" in text.
			continue;
		}
		const name = match[1].toLowerCase();
		const end = findTagEnd(html, lt + match[0].length);
		if (end === -1) {
			problems.push(`unterminated <${name}> tag`);
			break;
		}
		const attrs = new Map();
		const source = html.slice(lt + match[0].length, end).replace(/\/$/, '');
		for (const attr of source.matchAll(ATTRIBUTE)) {
			const key = attr[1].toLowerCase();
			if (attrs.has(key)) problems.push(`duplicate attribute "${key}" on <${name}>`);
			attrs.set(key, decodeEntities(attr[2] ?? attr[3] ?? attr[4] ?? ''));
		}
		const tag = { name, attrs, offset: lt };
		tags.push(tag);
		i = end + 1;
		if (RAW_TEXT.has(name)) {
			const close = html.toLowerCase().indexOf(`</${name}`, i);
			if (close === -1) {
				problems.push(`unclosed <${name}>`);
				break;
			}
			tag.text = html.slice(i, close);
			i = close;
		}
	}
	return { doctype, tags, problems };
}

/** Index of the ">" that ends a start tag, skipping quoted attribute values. */
function findTagEnd(html, from) {
	let quote = '';
	for (let i = from; i < html.length; i++) {
		const c = html[i];
		if (quote) {
			if (c === quote) quote = '';
		} else if (c === '"' || c === "'") {
			quote = c;
		} else if (c === '>') {
			return i;
		}
	}
	return -1;
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Decodes the character references that appear in generated attributes. */
export function decodeEntities(value) {
	return value.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec, hex, name) => {
		if (dec) return String.fromCodePoint(Number.parseInt(dec, 10));
		if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
		return NAMED[name.toLowerCase()] ?? whole;
	});
}
