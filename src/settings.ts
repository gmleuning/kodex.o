import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import type KodexPlugin from './main';
import { clearCache } from './sources';

export type SectionKey = 'krdict' | 'hanja' | 'wiki' | 'examples';
export const SECTION_KEYS: SectionKey[] = ['krdict', 'hanja', 'wiki', 'examples'];

export interface KodexSettings {
	sectionOrder: SectionKey[];
	krdictKey: string;
	showKrdict: boolean;
	showHanja: boolean;
	showWiktionary: boolean;
	showExamples: boolean;
	tatoebaLimit: number;
	examplesShown: number;
	noteFolder: string;
	noteTags: string;
	noteExamples: number;
	noteWiktionary: boolean;
	openNoteAfterCreate: boolean;
	fontKo: string;
	fontHan: string;
}

export const DEFAULT_SETTINGS: KodexSettings = {
	sectionOrder: [...SECTION_KEYS],
	krdictKey: '',
	showKrdict: true,
	showHanja: true,
	showWiktionary: true,
	showExamples: true,
	tatoebaLimit: 50,
	examplesShown: 10,
	noteFolder: 'Korean/Vocabulary',
	noteTags: 'korean, vocab',
	noteExamples: 5,
	noteWiktionary: true,
	openNoteAfterCreate: true,
	fontKo: '',
	fontHan: '',
};

export class KodexSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: KodexPlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const s = this.plugin.settings;
		containerEl.empty();

		const save = async () => {
			await this.plugin.saveSettings();
		};
		const num = (v: string, min: number, max: number, fallback: number) => {
			const n = parseInt(v, 10);
			return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
		};

		new Setting(containerEl).setName('KRDict').setHeading();
		const keyDesc = createFragment((f) => {
			f.appendText('Free key from the National Institute of Korean Language. Get one at ');
			f.createEl('a', { text: 'krdict.korean.go.kr/openApi', href: 'https://krdict.korean.go.kr/openApi/openApiInfo' });
			f.appendText('. Without a key everything except the KRDict sections still works.');
		});
		new Setting(containerEl)
			.setName('API key')
			.setDesc(keyDesc)
			.addText((t) => {
				t.inputEl.type = 'password';
				t.setPlaceholder('32-character key')
					.setValue(s.krdictKey)
					.onChange(async (v) => {
						s.krdictKey = v.trim();
						await save();
					});
			});

		new Setting(containerEl).setName('Panel').setHeading();
		new Setting(containerEl).setDesc('Turn sections on or off, and use the arrows to change the order they appear in.');
		const info: Record<SectionKey, { name: string; desc: string; show: 'showKrdict' | 'showHanja' | 'showWiktionary' | 'showExamples' }> = {
			krdict: { name: 'KRDict definitions', desc: 'Korean definitions with English translations, word type and pronunciation.', show: 'showKrdict' },
			hanja: { name: 'Hanja', desc: 'Hanja box with 훈음 and English gloss for each character.', show: 'showHanja' },
			wiki: { name: 'Wiktionary', desc: 'Wiktionary definitions and etymology.', show: 'showWiktionary' },
			examples: { name: 'Examples', desc: 'Example sentences from Tatoeba.', show: 'showExamples' },
		};
		const move = async (i: number, d: number) => {
			const o = s.sectionOrder;
			[o[i], o[i + d]] = [o[i + d], o[i]];
			await save();
			this.display();
		};
		s.sectionOrder.forEach((key, i, order) => {
			const { name, desc, show } = info[key];
			new Setting(containerEl)
				.setName(name)
				.setDesc(desc)
				.addExtraButton((b) => {
					b.setIcon('arrow-up').setTooltip('Move up').onClick(() => void move(i, -1));
					b.setDisabled(i === 0);
				})
				.addExtraButton((b) => {
					b.setIcon('arrow-down').setTooltip('Move down').onClick(() => void move(i, 1));
					b.setDisabled(i === order.length - 1);
				})
				.addToggle((t) =>
					t.setValue(s[show]).onChange(async (v) => {
						s[show] = v;
						await save();
					}),
				);
		});
		new Setting(containerEl)
			.setName('Examples to fetch')
			.setDesc('How many sentences to request from Tatoeba per search (1–200).')
			.addText((t) =>
				t.setValue(String(s.tatoebaLimit)).onChange(async (v) => {
					s.tatoebaLimit = num(v, 1, 200, DEFAULT_SETTINGS.tatoebaLimit);
					await save();
				}),
			);
		new Setting(containerEl)
			.setName('Examples shown at first')
			.setDesc('The rest appear with "Show more".')
			.addText((t) =>
				t.setValue(String(s.examplesShown)).onChange(async (v) => {
					s.examplesShown = num(v, 1, 200, DEFAULT_SETTINGS.examplesShown);
					await save();
				}),
			);
		new Setting(containerEl)
			.setName('Korean font')
			.setDesc('Font family for Hangul in the panel. Leave empty to use the theme font.')
			.addText((t) =>
				t.setPlaceholder('Noto Sans KR').setValue(s.fontKo).onChange(async (v) => {
					s.fontKo = v.trim();
					await save();
					this.plugin.applyFonts();
				}),
			);
		new Setting(containerEl)
			.setName('Hanja font')
			.setDesc('Font family for hanja. Leave empty to use the theme font.')
			.addText((t) =>
				t.setPlaceholder('Noto Serif KR').setValue(s.fontHan).onChange(async (v) => {
					s.fontHan = v.trim();
					await save();
					this.plugin.applyFonts();
				}),
			);

		new Setting(containerEl).setName('Vocabulary notes').setHeading();
		new Setting(containerEl)
			.setName('Folder')
			.setDesc('Where new vocabulary notes are created. Created if missing.')
			.addText((t) =>
				t.setPlaceholder(DEFAULT_SETTINGS.noteFolder).setValue(s.noteFolder).onChange(async (v) => {
					s.noteFolder = v.trim().replace(/^\/+|\/+$/g, '');
					await save();
				}),
			);
		new Setting(containerEl)
			.setName('Tags')
			.setDesc('Comma-separated tags added to the frontmatter of new notes.')
			.addText((t) =>
				t.setValue(s.noteTags).onChange(async (v) => {
					s.noteTags = v;
					await save();
				}),
			);
		new Setting(containerEl)
			.setName('Examples in note')
			.setDesc('How many example sentences to copy into a new note (0 for none).')
			.addText((t) =>
				t.setValue(String(s.noteExamples)).onChange(async (v) => {
					s.noteExamples = num(v, 0, 50, DEFAULT_SETTINGS.noteExamples);
					await save();
				}),
			);
		new Setting(containerEl)
			.setName('Wiktionary in note')
			.setDesc('Add Wiktionary glosses and etymology to new notes.')
			.addToggle((t) =>
				t.setValue(s.noteWiktionary).onChange(async (v) => {
					s.noteWiktionary = v;
					await save();
				}),
			);
		new Setting(containerEl)
			.setName('Open note after creating it')
			.addToggle((t) =>
				t.setValue(s.openNoteAfterCreate).onChange(async (v) => {
					s.openNoteAfterCreate = v;
					await save();
				}),
			);

		new Setting(containerEl).setName('Cache').setHeading();
		new Setting(containerEl)
			.setName('Clear cache')
			.setDesc('Lookups are cached in memory for 6 hours. Clear it to refetch everything.')
			.addButton((b) =>
				b.setButtonText('Clear').onClick(() => {
					clearCache();
					new Notice('KoDex.o cache cleared');
				}),
			);
	}
}
