// Allow-list sanitizer for HTML fetched from Wiktionary before it is shown in Obsidian.

const ALLOWED_TAGS = new Set([
	'A', 'B', 'I', 'EM', 'STRONG', 'SPAN', 'P', 'OL', 'UL', 'LI', 'DL', 'DT', 'DD', 'BR', 'SUB', 'SUP', 'SMALL',
	'SECTION', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'CODE', 'Q', 'BLOCKQUOTE',
	'DIV', 'RUBY', 'RT', 'RP', 'ABBR', 'S', 'U',
]);
const DROP_WITH_CONTENT = new Set([
	'SCRIPT', 'STYLE', 'LINK', 'META', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'IMG', 'SVG', 'MATH',
	'NOSCRIPT', 'TEMPLATE', 'AUDIO', 'VIDEO',
]);
const ALLOWED_ATTR = new Set(['href', 'lang', 'colspan', 'rowspan', 'title']);

export interface LinkRewrite {
	href?: string;
	data?: Record<string, string>;
}
export type LinkFn = (href: string, a: Element) => LinkRewrite | null;

export function sanitize<T extends Element>(node: T, linkFn?: LinkFn): T {
	const doc = node.ownerDocument;
	const walk = (el: Element) => {
		Array.from(el.childNodes).forEach((c) => {
			if (c.nodeType === Node.COMMENT_NODE) {
				c.remove();
				return;
			}
			if (c.nodeType !== Node.ELEMENT_NODE) return;
			const e = c as Element;
			const tag = e.tagName.toUpperCase();
			if (DROP_WITH_CONTENT.has(tag)) {
				e.remove();
				return;
			}
			if (!ALLOWED_TAGS.has(tag)) {
				walk(e);
				const frag = doc.createDocumentFragment();
				while (e.firstChild) frag.appendChild(e.firstChild);
				e.replaceWith(frag);
				return;
			}
			Array.from(e.attributes).forEach((a) => {
				if (!ALLOWED_ATTR.has(a.name)) e.removeAttribute(a.name);
			});
			if (tag === 'A') {
				const h = e.getAttribute('href') || '';
				if (/^\s*(javascript|data|vbscript):/i.test(h)) e.removeAttribute('href');
				else if (linkFn) {
					const r = linkFn(h, e);
					if (r?.href !== undefined) e.setAttribute('href', r.href);
					if (r?.data) Object.entries(r.data).forEach(([k, v]) => e.setAttribute('data-' + k, v));
				}
				e.addClass('external-link');
				e.setAttribute('target', '_blank');
				e.setAttribute('rel', 'noopener noreferrer');
			}
			walk(e);
		});
	};
	walk(node);
	return node;
}
