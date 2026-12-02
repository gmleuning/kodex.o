import { addIcon, Editor, normalizePath, Notice, Plugin, TFile, type WorkspaceLeaf } from 'obsidian';
import { ICON_ID, ICON_SVG } from './icon';
import { fullLookup } from './lookup';
import { buildNote, glossLine, noteFileName } from './note';
import { DEFAULT_SETTINGS, KodexSettingTab, SECTION_KEYS, type KodexSettings } from './settings';
import { setUserAgent } from './sources';
import { KodexView, VIEW_TYPE } from './view';

export default class KodexPlugin extends Plugin {
	settings!: KodexSettings;

	async onload() {
		await this.loadSettings();
		setUserAgent(this.manifest.version);
		addIcon(ICON_ID, ICON_SVG);
		this.applyFonts();

		this.registerView(VIEW_TYPE, (leaf) => new KodexView(leaf, this));
		this.addRibbonIcon(ICON_ID, 'Open KoDex', () => void this.activateView());

		this.addCommand({ id: 'open-panel', name: 'Open panel', callback: () => void this.activateView() });
		this.addCommand({
			id: 'look-up-selection',
			name: 'Look up selection',
			editorCallback: (editor) => {
				const q = this.selectionOrWord(editor);
				if (q) void this.lookup(q);
				else new Notice('KoDex: select a word first');
			},
		});
		this.addCommand({
			id: 'create-note-from-selection',
			name: 'Create vocabulary note from selection',
			editorCallback: (editor) => {
				const q = this.selectionOrWord(editor);
				if (q) void this.createNote(q);
				else new Notice('KoDex: select a word first');
			},
		});
		this.addCommand({
			id: 'create-note-from-panel',
			name: 'Create vocabulary note for the word in the panel',
			checkCallback: (checking) => {
				const q = this.panelView()?.current;
				if (!q) return false;
				if (!checking) void this.createNote(q);
				return true;
			},
		});
		this.addCommand({
			id: 'insert-gloss',
			name: 'Replace selection with word (hanja): English',
			editorCallback: (editor) => void this.insertGloss(editor),
		});

		this.registerEvent(
			this.app.workspace.on('editor-menu', (menu, editor) => {
				const q = this.selectionOrWord(editor);
				if (!q || q.length > 40) return;
				menu.addItem((item) =>
					item.setTitle(`Look up “${q}” in KoDex`).setIcon(ICON_ID).setSection('selection').onClick(() => void this.lookup(q)),
				);
				menu.addItem((item) =>
					item.setTitle(`Create vocabulary note for “${q}”`).setIcon('file-plus').setSection('selection').onClick(() => void this.createNote(q)),
				);
			}),
		);

		// obsidian://kodex?q=휴식
		this.registerObsidianProtocolHandler('kodex', (p) => {
			if (p.q) void this.lookup(p.q);
			else void this.activateView();
		});

		this.addSettingTab(new KodexSettingTab(this.app, this));
	}

	onunload() {
		document.body.style.removeProperty('--kodex-font-ko');
		document.body.style.removeProperty('--kodex-font-han');
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		// Keep the saved order valid: drop unknown keys, append any section added in a later version.
		const saved = Array.isArray(this.settings.sectionOrder) ? this.settings.sectionOrder : [];
		const order = saved.filter((k, i) => SECTION_KEYS.includes(k) && saved.indexOf(k) === i);
		SECTION_KEYS.forEach((k) => order.includes(k) || order.push(k));
		this.settings.sectionOrder = order;
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	applyFonts() {
		const set = (name: string, family: string) => {
			if (family) document.body.style.setProperty(name, `"${family.replace(/"/g, '')}"`);
			else document.body.style.removeProperty(name);
		};
		set('--kodex-font-ko', this.settings.fontKo);
		set('--kodex-font-han', this.settings.fontHan);
	}

	private panelView(): KodexView | null {
		const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
		return leaf && leaf.view instanceof KodexView ? leaf.view : null;
	}

	async activateView(): Promise<KodexView | null> {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = workspace.getLeavesOfType(VIEW_TYPE)[0] ?? null;
		if (!leaf) {
			leaf = workspace.getRightLeaf(false);
			if (!leaf) return null;
			await leaf.setViewState({ type: VIEW_TYPE, active: true });
		}
		await workspace.revealLeaf(leaf);
		return leaf.view instanceof KodexView ? leaf.view : null;
	}

	async lookup(q: string) {
		const view = await this.activateView();
		await view?.search(q);
	}

	selectionOrWord(editor: Editor): string {
		const sel = editor.getSelection().trim();
		if (sel) return sel.replace(/\s+/g, ' ');
		const range = editor.wordAt(editor.getCursor());
		if (!range) return '';
		return editor.getRange(range.from, range.to).replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '');
	}

	async insertGloss(editor: Editor) {
		const q = this.selectionOrWord(editor);
		if (!q) {
			new Notice('KoDex: select a word first');
			return;
		}
		const hadSelection = !!editor.getSelection().trim();
		const range = hadSelection ? null : editor.wordAt(editor.getCursor());
		const notice = new Notice(`KoDex: looking up ${q}…`, 0);
		try {
			const d = await fullLookup(q, this.settings);
			const line = glossLine(d);
			if (hadSelection) editor.replaceSelection(line);
			else if (range) editor.replaceRange(line, range.from, range.to);
		} finally {
			notice.hide();
		}
	}

	async createNote(q: string) {
		const folder = normalizePath(this.settings.noteFolder || '/');
		const path = normalizePath(`${folder === '/' ? '' : folder + '/'}${noteFileName(q)}.md`);
		const existing = this.app.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) {
			new Notice(`KoDex: ${existing.basename} already exists`);
			await this.app.workspace.getLeaf(false).openFile(existing);
			return;
		}
		const notice = new Notice(`KoDex: looking up ${q}…`, 0);
		try {
			const d = await fullLookup(q, this.settings);
			if (folder !== '/' && !this.app.vault.getAbstractFileByPath(folder)) await this.app.vault.createFolder(folder);
			const file = await this.app.vault.create(path, buildNote(d, this.settings));
			new Notice(`KoDex: created ${file.path}`);
			if (this.settings.openNoteAfterCreate) await this.app.workspace.getLeaf(false).openFile(file);
		} catch (e) {
			new Notice(`KoDex: could not create the note (${e instanceof Error ? e.message : String(e)})`);
		} finally {
			notice.hide();
		}
	}
}
