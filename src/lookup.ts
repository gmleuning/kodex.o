// Starts every source for one query. Each part is its own promise so the panel can render as results arrive;
// note creation simply awaits all of them.
import type { KodexSettings } from './settings';
import {
	HANGUL, hanOnly, krdict, krdictEnglish, tatoeba, wikiChar, wikiEnglish, wikiHanjaWord, wikiKorean, wikiUrl,
	type ExampleResult, type KrResult, type WikiChar, type WikiResult,
} from './sources';

export interface HanjaChar {
	ch: string;
	eumhun: string;
	gloss: string;
	url: string;
	detail: WikiChar;
}
export interface HanjaWord {
	word: string;
	url: string;
	chars: HanjaChar[];
}

export interface Lookup {
	q: string;
	english: boolean;
	krdict: Promise<KrResult>;
	wiki: Promise<WikiResult>;
	examples: Promise<ExampleResult>;
	hanja: Promise<HanjaWord[]>;
}

export interface LookupData {
	q: string;
	english: boolean;
	krdict: KrResult;
	wiki: WikiResult;
	examples: ExampleResult;
	hanja: HanjaWord[];
}

export const isEnglish = (q: string) => !HANGUL.test(q) && !hanOnly(q);

// Korean candidates for an English query, taken from Wiktionary's translation tables.
export function candidates(w: WikiResult): string[] {
	return [...new Set(w.translations.flatMap((t) => t.words).map((x) => x.replace(/[\s(].*$/, '')).filter((x) => HANGUL.test(x)))];
}

// Hanja spellings for a Korean word: KRDict's original-language field first, then Wiktionary.
export function collectHanja(k: KrResult, w: WikiResult): string[] {
	const fromKr = k.entries.flatMap((e) => e.original.filter((o) => /한자|hanja/i.test(o.type) || hanOnly(o.text)).map((o) => hanOnly(o.text)));
	return [...new Set([...fromKr, ...w.hanja].filter(Boolean))].slice(0, 4);
}

async function hanjaWords(words: string[]): Promise<HanjaWord[]> {
	const chars = new Map<string, Promise<WikiChar>>();
	const charInfo = (ch: string) => {
		let p = chars.get(ch);
		if (!p) chars.set(ch, (p = wikiChar(ch)));
		return p;
	};
	return Promise.all(
		words.map(async (word) => {
			const list = [...word];
			const [glosses, details] = await Promise.all([
				list.length > 1 ? wikiHanjaWord(word) : Promise.resolve({} as Record<string, string>),
				Promise.all(list.map(charInfo)),
			]);
			return {
				word,
				url: wikiUrl(word),
				chars: details.map((d) => ({ ch: d.ch, eumhun: d.eumhun, gloss: glosses[d.ch] || d.gloss, url: d.url, detail: d })),
			};
		}),
	);
}

export function startLookup(query: string, s: KodexSettings): Lookup {
	const q = query.trim();
	const english = isEnglish(q);
	// A bare hanja query (e.g. 休息) is treated as Korean: Wiktionary has the page, the hanja box shows the characters.
	const wiki = english ? wikiEnglish(q) : wikiKorean(q);
	const kr = english
		? wiki.then((w) => krdictEnglish(q, candidates(w), s.krdictKey))
		: hanOnly(q) === q
			? Promise.resolve<KrResult>({ entries: [] })
			: krdict(q, s.krdictKey);
	const examples = s.showExamples ? tatoeba(q, s.tatoebaLimit) : Promise.resolve<ExampleResult>({ items: [] });
	const hanja = english
		? Promise.resolve<HanjaWord[]>([])
		: Promise.all([kr, wiki]).then(([k, w]) => {
			const words = hanOnly(q) === q ? [q] : collectHanja(k, w);
			return hanjaWords(words);
		});
	return { q, english, krdict: kr, wiki, examples, hanja };
}

export async function fullLookup(query: string, s: KodexSettings): Promise<LookupData> {
	// Notes fetch examples only when they will include some, whatever the panel setting.
	const l = startLookup(query, { ...s, showExamples: s.noteExamples > 0 });
	const [krdictR, wiki, examples, hanja] = await Promise.all([l.krdict, l.wiki, l.examples, l.hanja]);
	return { q: l.q, english: l.english, krdict: krdictR, wiki, examples, hanja };
}
