// The KoDex side panel: search box, then KRDict, hanja, Wiktionary and example sections that fill in as each
// source answers.
import { ItemView, setIcon, WorkspaceLeaf } from 'obsidian';
import { ICON_ID } from './icon';
import { isEnglish, startLookup, type HanjaWord, type Lookup } from './lookup';
import type KodexPlugin from './main';
import { krdictSearchUrl, type ExampleResult, type KrEntry, type KrResult, type WikiChar, type WikiResult } from './sources';

export const VIEW_TYPE = 'kodex-view';

export class KodexView extends ItemView {
	private inputEl!: HTMLInputElement;
	private bodyEl!: HTMLElement;
	private backBtn!: HTMLElement;
	private fwdBtn!: HTMLElement;
	private noteBtn!: HTMLElement;
	private history: string[] = [];
	private hpos = -1;
	private token = 0;
	current = '';

	constructor(leaf: WorkspaceLeaf, private plugin: KodexPlugin) {
		super(leaf);
	}

	getViewType() {
		return VIEW_TYPE;
	}
	getDisplayText() {
		return this.current ? `KoDex: ${this.current}` : 'KoDex';
	}
	getIcon() {
		return ICON_ID;
	}

	async onOpen() {
		const root = this.contentEl;
		root.empty();
		root.addClass('kodex');

		const bar = root.createDiv({ cls: 'kodex-bar' });
		this.backBtn = this.iconButton(bar, 'arrow-left', 'Back', () => this.go(-1));
		this.fwdBtn = this.iconButton(bar, 'arrow-right', 'Forward', () => this.go(1));
		const form = bar.createEl('form', { cls: 'kodex-search' });
		this.inputEl = form.createEl('input', { type: 'search', placeholder: '한국어 or English…' });
		this.inputEl.setAttr('aria-label', 'Search word');
		form.addEventListener('submit', (e) => {
			e.preventDefault();
			void this.search(this.inputEl.value);
		});
		this.noteBtn = this.iconButton(bar, 'file-plus', 'Create vocabulary note', () => {
			if (this.current) void this.plugin.createNote(this.current);
		});

		this.bodyEl = root.createDiv({ cls: 'kodex-body' });
		this.bodyEl.addEventListener('click', (e) => this.onBodyClick(e));
		this.renderEmpty();
		this.updateNav();
	}

	async onClose() {
		this.token++;
	}

	private iconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void) {
		const b = parent.createEl('button', { cls: 'clickable-icon kodex-icon-btn', attr: { 'aria-label': label } });
		setIcon(b, icon);
		b.addEventListener('click', (e) => {
			e.preventDefault();
			onClick();
		});
		return b;
	}

	private updateNav() {
		this.backBtn.toggleClass('is-disabled', this.hpos <= 0);
		this.fwdBtn.toggleClass('is-disabled', this.hpos >= this.history.length - 1);
		this.noteBtn.toggleClass('is-disabled', !this.current);
	}

	private go(step: number) {
		const i = this.hpos + step;
		if (i < 0 || i >= this.history.length) return;
		this.hpos = i;
		void this.search(this.history[i], false);
	}

	// Links inside rendered Wiktionary HTML: Hangul / hanja targets search here, the rest open externally.
	private onBodyClick(e: MouseEvent) {
		const a = (e.target as HTMLElement).closest('a');
		if (!a) return;
		const q = a.getAttribute('data-kdq');
		if (q && !(e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			void this.search(q);
		}
	}

	private renderEmpty() {
		this.bodyEl.empty();
		const d = this.bodyEl.createDiv({ cls: 'kodex-empty' });
		d.createEl('p', { text: 'Type a Korean or English word, or select a word in a note and run “Look up selection”.' });
		if (!this.plugin.settings.krdictKey) {
			d.createEl('p', { cls: 'kodex-muted', text: 'Tip: add a free KRDict API key in Settings → KoDex.o for learner definitions.' });
		}
	}

	async search(raw: string, push = true) {
		const q = raw.trim();
		if (!q) return;
		const my = ++this.token;
		this.current = q;
		this.inputEl.value = q;
		if (push) {
			this.history = this.history.slice(0, this.hpos + 1);
			if (this.history[this.history.length - 1] !== q) this.history.push(q);
			this.hpos = this.history.length - 1;
		}
		this.updateNav();
		// Update the tab title.
		(this.leaf as WorkspaceLeaf & { updateHeader?: () => void }).updateHeader?.();

		const s = this.plugin.settings;
		const l = startLookup(q, s);
		const body = this.bodyEl;
		body.empty();

		const head = body.createDiv({ cls: 'kodex-head' });
		head.createSpan({ cls: 'kodex-q', text: q });
		const links = head.createDiv({ cls: 'kodex-links' });
		links.createEl('a', { text: 'Naver', href: `https://en.dict.naver.com/#/search?query=${encodeURIComponent(q)}` });
		links.createEl('a', { text: 'KRDict', href: krdictSearchUrl(q) });
		links.createEl('a', { text: 'Wiktionary', href: `https://en.wiktionary.org/wiki/${encodeURIComponent(q)}` });

		const alive = () => my === this.token;
		const english = isEnglish(q);
		const sec = (title: string, show: boolean) => (show ? this.section(body, title) : null);

		const equiv = english ? sec('Korean equivalents', true) : null;
		let kr: HTMLElement | null = null;
		let hanja: HTMLElement | null = null;
		let wiki: HTMLElement | null = null;
		let ex: HTMLElement | null = null;
		// Sections are created in the user's chosen order (Settings → Panel).
		for (const key of s.sectionOrder) {
			if (key === 'krdict') kr = sec(english ? 'KRDict matches' : 'KRDict', s.showKrdict);
			else if (key === 'hanja') hanja = english ? null : sec('Hanja', s.showHanja);
			else if (key === 'wiki') wiki = sec('Wiktionary', s.showWiktionary);
			else if (key === 'examples') ex = sec('Examples', s.showExamples);
		}

		const fill = <T>(el: HTMLElement | null, p: Promise<T>, render: (el: HTMLElement, v: T) => void) => {
			if (!el) return;
			p.then((v) => {
				if (!alive()) return;
				el.empty();
				render(el, v);
				if (!el.hasChildNodes()) el.closest('.kodex-section')?.addClass('is-empty');
			}).catch((err) => {
				if (!alive()) return;
				el.empty();
				el.createDiv({ cls: 'kodex-error', text: String(err) });
			});
		};
		fill(equiv, l.wiki, (el, w) => this.renderEquivalents(el, w));
		fill(kr, l.krdict, (el, r) => this.renderKrdict(el, r, english));
		fill(hanja, l.hanja, (el, h) => this.renderHanja(el, h));
		fill(wiki, l.wiki, (el, w) => this.renderWiki(el, w));
		fill(ex, l.examples, (el, r) => this.renderExamples(el, r));
		this.watchEmpty(l, body, my);
	}

	// Shown when every source came back empty.
	private watchEmpty(l: Lookup, body: HTMLElement, my: number) {
		Promise.allSettled([l.krdict, l.wiki, l.examples, l.hanja]).then((rs) => {
			if (my !== this.token) return;
			const [k, w, e, h] = rs.map((r) => (r.status === 'fulfilled' ? r.value : null)) as [KrResult | null, WikiResult | null, ExampleResult | null, HanjaWord[] | null];
			const nothing = !k?.entries.length && !w?.groups.length && !w?.translations.length && !e?.items.length && !h?.length;
			if (nothing) body.createDiv({ cls: 'kodex-empty', text: 'No results.' });
		});
	}

	private section(parent: HTMLElement, title: string): HTMLElement {
		const d = parent.createEl('details', { cls: 'kodex-section' });
		d.open = true;
		d.createEl('summary', { text: title });
		const c = d.createDiv({ cls: 'kodex-section-body' });
		c.createDiv({ cls: 'kodex-loading', text: 'Loading…' });
		return c;
	}

	private searchLink(parent: HTMLElement, text: string, cls = 'kodex-word') {
		const a = parent.createEl('a', { cls, text, href: '#' });
		a.addEventListener('click', (e) => {
			e.preventDefault();
			void this.search(text);
		});
		return a;
	}

	// ---------------------------------------------------------------- sections

	private renderEquivalents(el: HTMLElement, w: WikiResult) {
		if (!w.translations.length) return;
		const ul = el.createEl('ul', { cls: 'kodex-equiv' });
		w.translations.forEach((t) => {
			const li = ul.createEl('li');
			if (t.gloss) li.createSpan({ cls: 'kodex-muted', text: t.gloss + ': ' });
			t.words.forEach((x, i) => {
				if (i) li.appendText(', ');
				this.searchLink(li, x);
			});
		});
	}

	private renderKrdict(el: HTMLElement, r: KrResult, english: boolean) {
		if (r.error && !r.entries.length) {
			el.createDiv({ cls: 'kodex-error', text: r.error });
			return;
		}
		r.entries.forEach((e) => this.renderKrEntry(el, e, english));
	}

	private renderKrEntry(el: HTMLElement, e: KrEntry, english: boolean) {
		const box = el.createDiv({ cls: 'kodex-entry' });
		const h = box.createDiv({ cls: 'kodex-entry-head' });
		if (english) this.searchLink(h, e.word, 'kodex-word kodex-headword');
		else h.createSpan({ cls: 'kodex-headword', text: e.word });
		if (e.supNo && e.supNo !== '0') h.createEl('sup', { text: e.supNo });
		e.original.forEach((o) => h.createSpan({ cls: 'kodex-han', text: o.text }));
		if (e.pron) h.createSpan({ cls: 'kodex-muted', text: `[${e.pron}]` });
		const tags = [e.pos, e.wordType, e.grade].filter(Boolean);
		tags.forEach((t) => h.createSpan({ cls: 'kodex-tag', text: t }));
		const ol = box.createEl('ol', { cls: 'kodex-senses' });
		e.senses.forEach((s) => {
			const li = ol.createEl('li');
			if (s.enWord) li.createDiv({ cls: 'kodex-en-word', text: s.enWord });
			li.createDiv({ cls: 'kodex-def', text: s.def });
			if (s.enDef) li.createDiv({ cls: 'kodex-muted', text: s.enDef });
		});
	}

	private renderHanja(el: HTMLElement, words: HanjaWord[]) {
		words.forEach((w) => {
			const wrap = el.createDiv({ cls: 'kodex-hanja' });
			const row = wrap.createDiv({ cls: 'kodex-hanja-row' });
			const detail = wrap.createDiv({ cls: 'kodex-hanja-detail' });
			w.chars.forEach((c) => {
				const cellEl = row.createDiv({ cls: 'kodex-hanja-cell', attr: { tabindex: '0', role: 'button' } });
				cellEl.createDiv({ cls: 'kodex-han kodex-hanja-char', text: c.ch });
				if (c.eumhun) cellEl.createDiv({ cls: 'kodex-hanja-eumhun', text: c.eumhun });
				if (c.gloss) cellEl.createDiv({ cls: 'kodex-hanja-gloss', text: c.gloss });
				const open = () => {
					const was = cellEl.hasClass('is-active');
					row.findAll('.kodex-hanja-cell').forEach((x) => x.removeClass('is-active'));
					detail.empty();
					if (was) return;
					cellEl.addClass('is-active');
					this.renderCharDetail(detail, c.detail);
				};
				cellEl.addEventListener('click', open);
				cellEl.addEventListener('keydown', (e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						open();
					}
				});
			});
			if (w.chars.length > 1) {
				const foot = wrap.createDiv({ cls: 'kodex-muted kodex-small' });
				foot.createEl('a', { text: `${w.word} on Wiktionary`, href: w.url });
			}
		});
	}

	private renderCharDetail(el: HTMLElement, c: WikiChar) {
		const head = el.createDiv({ cls: 'kodex-entry-head' });
		head.createSpan({ cls: 'kodex-han kodex-headword', text: c.ch });
		if (c.eumhun) head.createSpan({ text: c.eumhun });
		head.createEl('a', { text: 'Wiktionary', href: c.url, cls: 'kodex-small' });
		head.createEl('a', { text: 'Naver 한자사전', href: `https://hanja.dict.naver.com/#/search?query=${encodeURIComponent(c.ch)}`, cls: 'kodex-small' });
		c.translingual.forEach((p) => el.appendChild(document.importNode(p, true)));
		if (c.zhDefs.length) {
			el.createDiv({ cls: 'kodex-subhead', text: 'Meanings (Chinese entry)' });
			const ol = el.createEl('ol');
			c.zhDefs.forEach((x) => ol.createEl('li', { text: x }));
		}
		if (c.glyph?.hasChildNodes()) {
			el.createDiv({ cls: 'kodex-subhead', text: 'Glyph origin' });
			el.appendChild(document.importNode(c.glyph, true));
		}
		if (c.error) el.createDiv({ cls: 'kodex-error', text: c.error });
	}

	private renderWiki(el: HTMLElement, w: WikiResult) {
		if (w.error) {
			el.createDiv({ cls: 'kodex-error', text: w.error });
			return;
		}
		if (!w.groups.length) return;
		w.groups.forEach((g) => {
			const box = el.createDiv({ cls: 'kodex-wiki' });
			if (w.groups.length > 1) {
				const h = box.createDiv({ cls: 'kodex-subhead', text: g.label || 'Etymology' });
				if (g.hanja) h.createSpan({ cls: 'kodex-han', text: ' ' + g.hanja });
			}
			if (g.etym) box.createDiv({ cls: 'kodex-etym', text: g.etym });
			box.appendChild(document.importNode(g.defs, true));
		});
	}

	private renderExamples(el: HTMLElement, r: ExampleResult) {
		if (r.error && !r.items.length) {
			el.createDiv({ cls: 'kodex-error', text: r.error });
			return;
		}
		if (!r.items.length) return;
		const ul = el.createEl('ul', { cls: 'kodex-examples' });
		const step = this.plugin.settings.examplesShown;
		let shown = 0;
		const more = el.createEl('button', { cls: 'kodex-more' });
		const showMore = () => {
			r.items.slice(shown, shown + step).forEach((x) => {
				const li = ul.createEl('li');
				li.createDiv({ cls: 'kodex-ex-ko', text: x.ko });
				const en = li.createDiv({ cls: 'kodex-ex-en', text: x.en + ' ' });
				en.createEl('a', { text: x.source, href: x.href, cls: 'kodex-small' });
			});
			shown = Math.min(r.items.length, shown + step);
			more.setText(`Show more (${r.items.length - shown})`);
			more.toggle(shown < r.items.length);
		};
		more.addEventListener('click', showMore);
		showMore();
	}
}
