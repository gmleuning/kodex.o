// Data sources: KRDict (한국어기초사전 / 한국어-영어 학습사전), Wiktionary and Tatoeba.
// Requests go through Obsidian's requestUrl (no CORS limits, works on desktop and mobile).
import { requestUrl } from 'obsidian';
import { sanitize } from './sanitize';

export const HAN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]/u;
const HAN_RUN = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\u{20000}-\u{2FA1F}]+/gu;
export const HANGUL = /[\uAC00-\uD7A3]/;
export const hanOnly = (s: string) => (s || '').match(HAN_RUN)?.join('') ?? '';

// ------------------------------------------------------------------ fetch + cache

interface Fetched {
	ok: boolean;
	status: number;
	body: string;
}

const TTL = 6 * 3600 * 1000;
const MAX_CACHE = 400;
const cache = new Map<string, { t: number; r: Fetched }>();
let userAgent = 'KoDex.o (Obsidian plugin)';

export function setUserAgent(version: string) {
	userAgent = `KoDex.o/${version} (Obsidian plugin)`;
}

export function clearCache() {
	cache.clear();
}

async function get(url: string): Promise<Fetched> {
	const hit = cache.get(url);
	if (hit && Date.now() - hit.t < TTL) return hit.r;
	let r: Fetched;
	try {
		const res = await requestUrl({ url, headers: { 'Api-User-Agent': userAgent }, throw: false });
		r = { ok: res.status >= 200 && res.status < 300, status: res.status, body: res.text };
	} catch (e) {
		r = { ok: false, status: 0, body: String(e) };
	}
	// Cache successes and 404s (missing Wiktionary pages), not transient errors.
	if (r.ok || r.status === 404) {
		cache.set(url, { t: Date.now(), r });
		if (cache.size > MAX_CACHE) {
			const oldest = cache.keys().next().value;
			if (oldest !== undefined) cache.delete(oldest);
		}
	}
	return r;
}

const parseXml = (s: string) => new DOMParser().parseFromString(s, 'text/xml');
const parseHtml = (s: string) => new DOMParser().parseFromString(s, 'text/html');
const kid = (el: Element | null, sel: string) => (el ? el.querySelector(':scope > ' + sel) : null);
const kt = (el: Element | null, sel: string) => kid(el, sel)?.textContent?.trim() ?? '';
const oneLine = (s: string | null | undefined) => (s || '').replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ KRDict

export interface KrSense {
	def: string;
	enWord: string;
	enDef: string;
}
export interface KrEntry {
	code: string;
	word: string;
	supNo: string;
	pos: string;
	grade: string;
	link: string;
	pron: string;
	origin: string;
	wordType: string;
	original: { text: string; type: string }[];
	senses: KrSense[];
}
export interface KrResult {
	entries: KrEntry[];
	error?: string;
}

const KR = 'https://krdict.korean.go.kr/api/';
export const krdictSearchUrl = (q: string) =>
	'https://krdict.korean.go.kr/eng/dicSearch/search?nation=eng&nationCode=6&mainSearchWord=' + encodeURIComponent(q);

export async function krdict(q: string, key: string): Promise<KrResult> {
	if (!key) return { entries: [], error: 'No KRDict API key set. Add one in Settings → KoDex.o.' };
	const base = `${KR}search?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&part=word&translated=y&trans_lang=1&num=20&sort=dict`;
	let r = await get(base + '&advanced=y&method=exact');
	let doc = r.ok ? parseXml(r.body) : null;
	let err = krError(doc, r);
	let items = doc && !err ? Array.from(doc.querySelectorAll('channel > item')) : [];
	if (!items.length) {
		r = await get(base);
		doc = r.ok ? parseXml(r.body) : null;
		err = krError(doc, r);
		items = doc && !err
			? Array.from(doc.querySelectorAll('channel > item')).filter((it) => kt(it, 'word').replace(/[-^]/g, '') === q)
			: [];
	}
	if (err && !items.length) return { entries: [], error: err };
	const entries = await Promise.all(items.slice(0, 8).map((it) => krView(it, key)));
	return { entries };
}

function krError(doc: Document | null, r: Fetched): string {
	if (!r.ok) return `KRDict request failed (${r.status || 'network'}): ${String(r.body).slice(0, 160)}`;
	if (!doc) return 'KRDict: empty response';
	const e = doc.querySelector('error');
	if (e) return `KRDict error ${kt(e, 'error_code')}: ${kt(e, 'message')}`;
	if (doc.querySelector('parsererror')) return 'KRDict: could not parse the response';
	return '';
}

// The search item has senses with English; the view call adds word type (고유어/한자어), original language
// (hanja) and pronunciation.
async function krView(item: Element, key: string): Promise<KrEntry> {
	const entry: KrEntry = {
		code: kt(item, 'target_code'),
		word: kt(item, 'word'),
		supNo: kt(item, 'sup_no'),
		pos: kt(item, 'pos'),
		grade: kt(item, 'word_grade'),
		link: kt(item, 'link'),
		pron: kt(item, 'pronunciation'),
		origin: kt(item, 'origin'),
		wordType: '',
		original: [],
		senses: Array.from(item.querySelectorAll(':scope > sense')).map(krSense),
	};
	if (!entry.code) return entry;
	const r = await get(`${KR}view?key=${encodeURIComponent(key)}&method=target_code&q=${entry.code}&translated=y&trans_lang=1`);
	if (!r.ok) return entry;
	const d = parseXml(r.body);
	const wi = d.querySelector('item word_info') || d.querySelector('word_info');
	if (!wi) return entry;
	entry.wordType = kt(wi, 'word_type');
	entry.original = Array.from(wi.querySelectorAll('original_language_info')).map((o) => ({
		text: kt(o, 'original_language'),
		type: kt(o, 'language_type'),
	}));
	const prons = Array.from(wi.querySelectorAll('pronunciation_info > pronunciation')).map((p) => p.textContent?.trim() ?? '');
	if (prons.filter(Boolean).length) entry.pron = prons.filter(Boolean).join(', ');
	if (!entry.pos) entry.pos = wi.querySelector('pos')?.textContent?.trim() ?? '';
	if (!entry.grade) entry.grade = kt(wi, 'word_grade');
	const viewSenses = Array.from(wi.querySelectorAll('sense_info')).map(krSense);
	if (viewSenses.length) entry.senses = viewSenses;
	return entry;
}

function krSense(s: Element): KrSense {
	const trs = Array.from(s.querySelectorAll(':scope > translation'));
	const tr = trs.find((t) => /영어|english/i.test(kt(t, 'trans_lang')) || !kt(t, 'trans_lang')) || trs[0];
	return { def: kt(s, 'definition'), enWord: tr ? kt(tr, 'trans_word') : '', enDef: tr ? kt(tr, 'trans_dfn') : '' };
}

// English query: look up Korean candidates in KRDict and keep the senses whose English matches.
export async function krdictEnglish(q: string, candidates: string[], key: string): Promise<KrResult> {
	if (!key) return { entries: [], error: 'No KRDict API key set. Add one in Settings → KoDex.o.' };
	const re = new RegExp('(^|[^a-z])' + q.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)', 'i');
	const out: KrEntry[] = [];
	let error = '';
	for (const c of candidates.slice(0, 8)) {
		const r = await krdict(c, key);
		if (r.error) {
			error = r.error;
			continue;
		}
		r.entries.forEach((e) => {
			const senses = e.senses.filter((s) => re.test(s.enWord) || re.test(s.enDef));
			if (senses.length && !out.some((o) => o.code === e.code)) out.push({ ...e, senses });
		});
	}
	return { entries: out, error: out.length ? undefined : error || undefined };
}

// ------------------------------------------------------------------ Wiktionary

export const wikiUrl = (t: string) => 'https://en.wiktionary.org/wiki/' + encodeURIComponent(t);

interface WikiDoc {
	doc?: Document;
	missing?: boolean;
	error?: string;
}

async function wikiDoc(title: string): Promise<WikiDoc> {
	const t = encodeURIComponent(title);
	let r = await get('https://en.wiktionary.org/api/rest_v1/page/html/' + t);
	// Fall back to the core MediaWiki REST API if the older endpoint is unavailable.
	if (!r.ok && r.status !== 404) r = await get(`https://en.wiktionary.org/w/rest.php/v1/page/${t}/html`);
	if (r.status === 404) return { missing: true };
	if (!r.ok) return { error: `Wiktionary request failed (${r.status || 'network'})` };
	return { doc: parseHtml(r.body) };
}

function langSection(doc: Document, lang: string): Element | null {
	const h = Array.from(doc.querySelectorAll('h2')).find((x) => x.textContent?.trim() === lang);
	return h ? h.closest('section') || h.parentElement : null;
}

function subsections(sec: Element, re: RegExp): Element[] {
	return Array.from(sec.querySelectorAll('h3, h4, h5'))
		.filter((h) => re.test(h.textContent?.trim() ?? ''))
		.map((h) => (h.closest('section') || h.parentElement) as Element)
		.filter(Boolean);
}

function stripJunk<T extends Element>(el: T): T {
	el.querySelectorAll(
		'.mw-editsection, .mw-empty-elt, sup.reference, .reference, link, style, .NavFrame, .navbox, .maintenance-line, .checksense, .interProject, .sister-project, .audiotable, .floatright, figure, .thumb',
	).forEach((n) => n.remove());
	return el;
}

// Hangul titles become in-plugin lookups (data-kdq); everything else opens on Wiktionary.
function wikiLink(href: string, a: Element) {
	let title = '';
	let url = href;
	try {
		const u = new URL(href, 'https://en.wiktionary.org/wiki/');
		url = u.href;
		title = decodeURIComponent(u.pathname.replace(/^\/wiki\//, '').replace(/^\.\//, ''));
	} catch {
		/* keep href as is */
	}
	const text = a.textContent?.trim() ?? '';
	if (title && HANGUL.test(title) && !title.includes(':')) return { href: url, data: { kdq: title } };
	if (text && hanOnly(text) === text.replace(/\s/g, '')) return { href: url, data: { kdq: hanOnly(text) } };
	return { href: url };
}

function sanitizeClone<T extends Element>(el: T): T {
	const c = stripJunk(el.cloneNode(true) as T);
	return sanitize(c, wikiLink);
}

export function liText(li: Element): string {
	const c = li.cloneNode(true) as Element;
	c.querySelectorAll('ul, ol, dl, .mw-editsection, sup').forEach((n) => n.remove());
	return oneLine(c.textContent);
}

export interface WikiGroup {
	hanja: string;
	gloss: string;
	glosses: string[];
	etym: string;
	label: string;
	defs: HTMLElement;
}
export interface WikiResult {
	groups: WikiGroup[];
	hanja: string[];
	translations: { gloss: string; words: string[] }[];
	url: string;
	missing?: boolean;
	error?: string;
}

const ownText = (s: Element) =>
	Array.from(s.children)
		.filter((c) => /^(P|UL|OL|DL)$/.test(c.tagName))
		.map((c) => oneLine(c.textContent))
		.filter(Boolean)
		.join(' ');

const topGlosses = (el: Element) =>
	Array.from(el.querySelectorAll('ol > li'))
		.filter((li) => !li.parentElement?.closest('li'))
		.map(liText)
		.filter(Boolean);

// Wiktionary splits homographs into "Etymology 1/2/…" sections. Returns one group per etymology.
function etymGroups(body: HTMLElement, findHanja: (defs: Element, etym: string) => string): WikiGroup[] {
	const etymSecs = subsections(body, /^Etymology/);
	const nested = etymSecs.filter((s) => s.querySelector('section'));
	let groups: WikiGroup[];
	if (nested.length) {
		groups = nested.map((s) => {
			const etym = ownText(s);
			const head = s.querySelector(':scope > h3, :scope > h4');
			const defs = body.ownerDocument.createElement('div');
			Array.from(s.children).filter((c) => c.tagName === 'SECTION').forEach((c) => defs.appendChild(c));
			const glosses = topGlosses(defs);
			return { hanja: findHanja(defs, etym), gloss: glosses[0] ?? '', glosses, etym, label: head?.textContent?.trim() ?? '', defs };
		});
	} else {
		const etym = etymSecs.map(ownText).join(' ');
		etymSecs.forEach((s) => s.remove());
		const glosses = topGlosses(body);
		groups = [{ hanja: findHanja(body, etym), gloss: glosses[0] ?? '', glosses, etym, label: '', defs: body }];
	}
	groups.forEach((g) =>
		g.defs.querySelectorAll('li, p').forEach((n) => {
			if (!n.textContent?.trim()) n.remove();
		}),
	);
	return groups.filter((g) => g.defs.textContent?.trim() || g.etym);
}

export async function wikiKorean(q: string): Promise<WikiResult> {
	const empty = { groups: [], hanja: [], translations: [], url: wikiUrl(q) };
	const w = await wikiDoc(q);
	if (!w.doc) return { ...empty, missing: w.missing, error: w.error };
	const sec = langSection(w.doc, 'Korean');
	if (!sec) return { ...empty, missing: true };
	const body = sanitizeClone(sec) as unknown as HTMLElement;
	body.querySelector('h2')?.remove();
	subsections(body, /^(Pronunciation|References|Further reading|Anagrams|See also)/).forEach((s) => s.remove());
	const hanjaIn = (el: Element, etymText: string) => {
		for (const p of Array.from(el.querySelectorAll('p'))) {
			const m = p.textContent?.match(/hanja\s+([^\s)]+)/);
			if (m && hanOnly(m[1])) return hanOnly(m[1]);
		}
		const m = (etymText || '').match(/(?:word from|from)\s+([^\s.,;()]+)/);
		return m ? hanOnly(m[1]) : '';
	};
	const groups = etymGroups(body, hanjaIn);
	return { ...empty, groups, hanja: [...new Set(groups.map((g) => g.hanja).filter(Boolean))] };
}

export async function wikiEnglish(q: string): Promise<WikiResult> {
	const empty = { groups: [], hanja: [], translations: [], url: wikiUrl(q) };
	let w = await wikiDoc(q);
	if (w.missing && q !== q.toLowerCase()) w = await wikiDoc(q.toLowerCase());
	if (!w.doc) return { ...empty, missing: w.missing, error: w.error };
	const sec = langSection(w.doc, 'English');
	if (!sec) return { ...empty, missing: true };

	// Korean translations, read before sanitizing (translation tables live inside .NavFrame).
	const translations: { gloss: string; words: string[] }[] = [];
	sec.querySelectorAll('li').forEach((li) => {
		if (!/^\s*Korean\s*:/.test(li.textContent ?? '')) return;
		const frame = li.closest('.NavFrame, details, table');
		let gloss = '';
		if (frame) {
			const prev = frame.previousElementSibling;
			const head = frame.querySelector('.NavHead, summary') || (prev?.classList.contains('NavHead') ? prev : null);
			gloss = head ? oneLine(head.textContent).replace(/^[▼▲►\s]+/, '') : frame.getAttribute('data-gloss') || '';
		}
		const words = Array.from(li.querySelectorAll('[lang="ko"]'))
			.map((e) => (e.textContent ?? '').replace(/\s*[(（].*$/, '').trim()) // 휴식(休息) → 휴식
			.filter((t) => HANGUL.test(t));
		if (words.length) translations.push({ gloss, words: [...new Set(words)] });
	});

	const body = sanitizeClone(sec) as unknown as HTMLElement;
	body.querySelector('h2')?.remove();
	subsections(body, /^(Pronunciation|References|Further reading|Anagrams|See also|Translations|Statistics|Hyponyms|Descendants)/).forEach((s) => s.remove());
	return { ...empty, groups: etymGroups(body, () => ''), translations };
}

// Per-character glosses from the Chinese "box" table on a hanja-word page (e.g. 休息).
export async function wikiHanjaWord(word: string): Promise<Record<string, string>> {
	const w = await wikiDoc(word);
	const glosses: Record<string, string> = {};
	if (!w.doc) return glosses;
	const chars = [...word];
	for (const t of Array.from(w.doc.querySelectorAll('table'))) {
		const rows = Array.from(t.querySelectorAll('tr'));
		if (rows.length < 2) continue;
		const charCells = Array.from(rows[1].querySelectorAll('td')).map((td) => td.textContent?.trim() ?? '');
		if (charCells.length !== chars.length || charCells.join('') !== chars.join('')) continue;
		// Gloss cells can hold a short and a full version (.vsShow / .vsHide): keep the full one.
		const thText = (th: Element) => {
			const c = th.cloneNode(true) as Element;
			c.querySelectorAll('.vsShow, .vsToggleElement').forEach((n) => n.remove());
			return oneLine(c.textContent);
		};
		const heads = Array.from(rows[0].querySelectorAll('th'))
			.map(thText)
			.filter((s, i) => i > 0 || s);
		const glossCells = heads.slice(-chars.length);
		chars.forEach((c, i) => {
			if (glossCells[i]) glosses[c] = glossCells[i];
		});
		break;
	}
	return glosses;
}

export interface WikiChar {
	ch: string;
	url: string;
	eumhun: string;
	gloss: string;
	zhDefs: string[];
	glyph?: HTMLElement;
	translingual: HTMLElement[];
	missing?: boolean;
	error?: string;
}

// Single-character page: Translingual header, Chinese glyph origin + definitions, Korean eumhun.
export async function wikiChar(ch: string): Promise<WikiChar> {
	const out: WikiChar = { ch, url: wikiUrl(ch), eumhun: '', gloss: '', zhDefs: [], translingual: [] };
	const w = await wikiDoc(ch);
	if (!w.doc) return { ...out, missing: w.missing, error: w.error };
	const tl = langSection(w.doc, 'Translingual');
	if (tl) {
		out.translingual = Array.from(tl.querySelectorAll('p'))
			.filter((p) => /radical|stroke|composition|Han character/i.test(p.textContent ?? ''))
			.slice(0, 2)
			.map((p) => sanitizeClone(p));
	}
	const zh = langSection(w.doc, 'Chinese');
	if (zh) {
		const go = subsections(zh, /^Glyph origin/)[0];
		if (go) {
			const box = w.doc.createElement('div');
			Array.from(go.children)
				.filter((c) => /^(P|UL|OL|DL)$/.test(c.tagName))
				.forEach((c) => box.appendChild(sanitizeClone(c)));
			out.glyph = box;
		}
		const defSec = subsections(zh, /^Definitions/)[0] || zh;
		const ol = defSec.querySelector('ol');
		if (ol) {
			out.zhDefs = Array.from(ol.children).map(liText).filter(Boolean).slice(0, 10);
			out.gloss = out.zhDefs[0] ?? '';
		}
	}
	const ko = langSection(w.doc, 'Korean');
	if (ko) {
		// Wiktionary writes e.g. "休 (eumhun 쉴 휴 (swil hyu))": keep the Hangul part.
		const m = (ko.textContent ?? '').match(/eumhun\s+([^()]+)/);
		if (m) out.eumhun = oneLine(m[1]);
	}
	return out;
}

// ------------------------------------------------------------------ Tatoeba

export interface Example {
	ko: string;
	en: string;
	source: string;
	href: string;
}
export interface ExampleResult {
	items: Example[];
	error?: string;
}

const TT = 'https://api.tatoeba.org/v1/sentences';

// Korean→English for Korean queries; English→Korean for English queries.
export async function tatoeba(q: string, limit: number): Promise<ExampleResult> {
	const english = !HANGUL.test(q);
	const [src, dst] = english ? ['eng', 'kor'] : ['kor', 'eng'];
	const terms = [q];
	if (!english) terms.push(/다$/.test(q) && q.length > 1 ? q.slice(0, -1) + '*' : q + '*');
	const seen = new Map<number, Example>();
	let error = '';
	for (const term of terms) {
		const url = `${TT}?lang=${src}&q=${encodeURIComponent(term)}&trans:lang=${dst}&showtrans=matching&sort=words&limit=${limit}`;
		const r = await get(url);
		if (!r.ok) {
			error = `Tatoeba request failed (${r.status || 'network'})`;
			continue;
		}
		let j: { data?: { id: number; text: string; translations?: unknown }[] };
		try {
			j = JSON.parse(r.body);
		} catch {
			continue;
		}
		for (const s of j.data ?? []) {
			const tr = ([] as unknown[]).concat(s.translations ?? []).flat() as { lang?: string; text?: string }[];
			const other = tr.filter((t) => t && t.lang === dst).map((t) => t.text ?? '');
			if (!other.length || seen.has(s.id)) continue;
			seen.set(s.id, {
				ko: english ? other[0] : s.text,
				en: english ? s.text : other[0],
				source: 'Tatoeba',
				href: `https://tatoeba.org/sentences/show/${s.id}`,
			});
		}
	}
	const items = [...seen.values()].sort((a, b) => a.ko.length - b.ko.length);
	return { items, error: items.length ? undefined : error || undefined };
}
