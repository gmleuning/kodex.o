// Turns a finished lookup into a Markdown vocabulary note, and a one-line gloss for inline use.
import type { LookupData } from './lookup';
import type { KodexSettings } from './settings';
import { krdictSearchUrl } from './sources';

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const yamlStr = (s: string) => JSON.stringify(s);
const uniq = <T>(a: T[]) => [...new Set(a)];

export function noteFileName(q: string): string {
	return q.replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim() || 'untitled';
}

// English words KRDict gives for this word, deduplicated, in order.
function englishWords(d: LookupData): string[] {
	return uniq(
		d.krdict.entries
			.flatMap((e) => e.senses.map((s) => s.enWord))
			.flatMap((w) => w.split(/[;,]/))
			.map((w) => w.trim())
			.filter(Boolean),
	).slice(0, 6);
}

export function glossLine(d: LookupData): string {
	const hanja = d.hanja.map((h) => h.word).join(', ');
	let en = englishWords(d).slice(0, 3).join(', ');
	if (!en) en = d.wiki.groups[0]?.gloss ?? '';
	return d.q + (hanja ? ` (${hanja})` : '') + (en ? `: ${en}` : '');
}

export function buildNote(d: LookupData, s: KodexSettings): string {
	const out: string[] = [];
	const k = d.krdict.entries;
	const first = k[0];
	const tags = s.noteTags.split(',').map((t) => t.trim().replace(/^#/, '').replace(/\s+/g, '-')).filter(Boolean);

	// Frontmatter
	out.push('---');
	out.push(`word: ${yamlStr(d.q)}`);
	if (d.hanja.length) out.push(`hanja: ${yamlStr(d.hanja.map((h) => h.word).join(', '))}`);
	const pos = uniq(k.map((e) => e.pos).filter(Boolean));
	if (pos.length) out.push(`pos: ${yamlStr(pos.join(', '))}`);
	if (first?.wordType) out.push(`type: ${yamlStr(first.wordType)}`);
	if (first?.grade) out.push(`level: ${yamlStr(first.grade)}`);
	if (first?.pron) out.push(`pronunciation: ${yamlStr(first.pron)}`);
	const en = englishWords(d);
	if (en.length) out.push(`english: [${en.map(yamlStr).join(', ')}]`);
	if (tags.length) out.push(`tags: [${tags.map(yamlStr).join(', ')}]`);
	out.push(`created: ${window.moment().format('YYYY-MM-DD')}`);
	out.push('---', '');

	// Title
	const title = d.q + (d.hanja.length ? ` (${d.hanja.map((h) => h.word).join(', ')})` : '');
	out.push(`# ${title}`, '');

	// English query: list the Korean equivalents as links to (future) notes.
	if (d.english && d.wiki.translations.length) {
		out.push('## Korean equivalents', '');
		d.wiki.translations.forEach((t) => {
			out.push(`- ${t.gloss ? `*${t.gloss}*: ` : ''}${t.words.map((w) => `[[${w}]]`).join(', ')}`);
		});
		out.push('');
	}

	// KRDict
	if (k.length) {
		out.push('## Definitions', '');
		k.forEach((e) => {
			const head = [
				`**${e.word}${e.supNo && e.supNo !== '0' ? e.supNo : ''}**`,
				e.pos,
				e.wordType,
				e.original.length ? e.original.map((o) => o.text).join(', ') : '',
				e.pron ? `[${e.pron}]` : '',
				e.grade,
			].filter(Boolean);
			if (k.length > 1 || d.english) out.push(head.join(' · '), '');
			else if (head.length > 1) out.push(head.slice(1).join(' · '), '');
			e.senses.forEach((sn, i) => {
				const enPart = sn.enWord ? ` — *${sn.enWord}*` : '';
				out.push(`${i + 1}. ${sn.def}${enPart}`);
				if (sn.enDef) out.push(`    ${sn.enDef}`);
			});
			out.push('');
		});
	}

	// Hanja
	const chars = d.hanja.flatMap((h) => h.chars);
	if (chars.length) {
		out.push('## Hanja', '');
		out.push('| Hanja | 훈음 | Meaning |', '|---|---|---|');
		const seen = new Set<string>();
		chars.forEach((c) => {
			if (seen.has(c.ch)) return;
			seen.add(c.ch);
			out.push(`| [${c.ch}](${c.url}) | ${cell(c.eumhun)} | ${cell(c.gloss)} |`);
		});
		out.push('');
	}

	// Wiktionary
	if (s.noteWiktionary && d.wiki.groups.length) {
		out.push('## Wiktionary', '');
		d.wiki.groups.forEach((g) => {
			if (d.wiki.groups.length > 1) out.push(`**${g.label || 'Etymology'}${g.hanja ? ` (${g.hanja})` : ''}**`, '');
			if (g.etym) out.push(`> ${g.etym}`, '');
			g.glosses.slice(0, 8).forEach((x, i) => out.push(`${i + 1}. ${x}`));
			if (g.glosses.length) out.push('');
		});
	}

	// Examples
	const ex = d.examples.items.slice(0, s.noteExamples);
	if (ex.length) {
		out.push('## Examples', '');
		ex.forEach((x) => out.push(`- ${x.ko}`, `    ${x.en} ([${x.source}](${x.href}))`));
		out.push('');
	}

	// Sources
	const src: string[] = [];
	if (k.length) src.push(`[KRDict](${krdictSearchUrl(d.english ? k[0].word : d.q)})`);
	if (d.wiki.groups.length || d.wiki.translations.length) src.push(`[Wiktionary](${d.wiki.url})`);
	src.push(`[Naver](https://en.dict.naver.com/#/search?query=${encodeURIComponent(d.q)})`);
	out.push('## Sources', '', src.join(' · '), '');
	return out.join('\n');
}
