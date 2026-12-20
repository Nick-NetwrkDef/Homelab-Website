// Minimal, strict XML parser for the files this site generates (RSS feed,
// sitemaps). Standard library only.
//
// It checks well-formedness and returns a small element tree. It rejects
// anything the generated files never contain, rather than trying to support
// it: document type declarations (DTDs, a common XML attack vector), and
// entity references other than the five predefined ones and character
// references.

const NAME = /^[A-Za-z_][\w.:-]*$/;
const ENTITY = /&(?:(lt|gt|amp|quot|apos)|#(\d+)|#x([0-9A-Fa-f]+));/g;
const PREDEFINED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

/**
 * @typedef {{ name: string, attrs: Record<string, string>, children: XmlElement[], text: string }} XmlElement
 */

/** Thrown for malformed input; `message` includes the line number. */
export class XmlError extends Error {}

/**
 * Parses an XML document.
 * @param {string} source
 * @returns {XmlElement} The root element.
 */
export function parseXml(source) {
	let i = source.charCodeAt(0) === 0xfeff ? 1 : 0;
	const fail = (message) => {
		const line = source.slice(0, i).split('\n').length;
		throw new XmlError(`line ${line}: ${message}`);
	};

	/** @type {XmlElement[]} */
	const stack = [];
	/** @type {XmlElement | undefined} */
	let root;

	if (source.startsWith('<?xml', i)) {
		const end = source.indexOf('?>', i);
		if (end === -1) fail('unterminated XML declaration');
		i = end + 2;
	}

	while (i < source.length) {
		const lt = source.indexOf('<', i);
		const textEnd = lt === -1 ? source.length : lt;
		if (textEnd > i) {
			const text = source.slice(i, textEnd);
			if (stack.length === 0) {
				if (text.trim() !== '') fail('text outside the root element');
			} else {
				stack.at(-1).text += decode(text, fail);
			}
			i = textEnd;
			continue;
		}

		if (source.startsWith('<!--', i)) {
			const end = source.indexOf('-->', i + 4);
			if (end === -1) fail('unterminated comment');
			if (source.slice(i + 4, end).includes('--')) fail('"--" inside a comment');
			i = end + 3;
		} else if (source.startsWith('<![CDATA[', i)) {
			if (stack.length === 0) fail('CDATA outside the root element');
			const end = source.indexOf(']]>', i + 9);
			if (end === -1) fail('unterminated CDATA section');
			stack.at(-1).text += source.slice(i + 9, end);
			i = end + 3;
		} else if (source.startsWith('<!', i)) {
			fail('document type declarations and other <! constructs are not allowed');
		} else if (source.startsWith('<?', i)) {
			const end = source.indexOf('?>', i + 2);
			if (end === -1) fail('unterminated processing instruction');
			if (/^<\?xml[\s?]/i.test(source.slice(i, i + 6))) fail('XML declaration must come first');
			i = end + 2;
		} else if (source.startsWith('</', i)) {
			const end = source.indexOf('>', i);
			if (end === -1) fail('unterminated end tag');
			const name = source.slice(i + 2, end).trim();
			const open = stack.pop();
			if (!open) fail(`unexpected end tag </${name}>`);
			if (open.name !== name) fail(`end tag </${name}> does not match <${open.name}>`);
			i = end + 1;
		} else {
			const { element, selfClosing, end } = readStartTag(source, i, fail);
			if (stack.length === 0) {
				if (root) fail(`second root element <${element.name}>`);
				root = element;
			} else {
				stack.at(-1).children.push(element);
			}
			if (!selfClosing) stack.push(element);
			i = end;
		}
	}

	if (stack.length > 0) fail(`unclosed element <${stack.at(-1).name}>`);
	if (!root) fail('no root element');
	return root;
}

function readStartTag(source, start, fail) {
	let i = start + 1;
	const nameMatch = /^[^\s/>]+/.exec(source.slice(i));
	if (!nameMatch || !NAME.test(nameMatch[0])) fail('invalid element name');
	const element = { name: nameMatch[0], attrs: {}, children: [], text: '' };
	i += nameMatch[0].length;
	for (;;) {
		const space = /^\s*/.exec(source.slice(i))[0].length;
		i += space;
		if (source.startsWith('/>', i)) return { element, selfClosing: true, end: i + 2 };
		if (source[i] === '>') return { element, selfClosing: false, end: i + 1 };
		if (i >= source.length) fail(`unterminated start tag <${element.name}>`);
		if (space === 0) fail(`missing space before an attribute in <${element.name}>`);
		const attr = /^([^\s=/>]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/.exec(source.slice(i));
		if (!attr || !NAME.test(attr[1])) fail(`malformed attribute in <${element.name}>`);
		if (Object.hasOwn(element.attrs, attr[1])) fail(`duplicate attribute ${attr[1]} in <${element.name}>`);
		element.attrs[attr[1]] = decode(attr[2] ?? attr[3], fail);
		i += attr[0].length;
	}
}

function decode(text, fail) {
	const bareAmpersand = text.replace(ENTITY, '').indexOf('&');
	if (bareAmpersand !== -1) fail('"&" that is not a predefined entity or character reference');
	return text.replace(ENTITY, (_, name, dec, hex) => {
		if (name) return PREDEFINED[name];
		const code = Number.parseInt(dec ?? hex, dec ? 10 : 16);
		if (code > 0x10ffff) fail('character reference out of range');
		return String.fromCodePoint(code);
	});
}

/** Direct children named `name`. */
export function children(element, name) {
	return element.children.filter((child) => child.name === name);
}

/** Trimmed text of the first direct child named `name`, or undefined. */
export function childText(element, name) {
	return children(element, name)[0]?.text.trim();
}
