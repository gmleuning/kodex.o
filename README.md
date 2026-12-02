<p align="center"><img src="assets/kodex.png" width="96" alt="KoDex.o logo"></p>

# KoDex.o

A Korean dictionary panel for [Obsidian](https://obsidian.md). Look up any Korean or English word without leaving
your notes, see its hanja broken down character by character, and turn it into a vocabulary note with one click.

KoDex.o is the Obsidian sibling of the **KoDex** Chrome extension. It uses the same sources, except Naver, which
has no public API (every lookup still links to the Naver page).

## Features

- **KRDict definitions.** Entries from 한국어기초사전 / 한국어-영어 학습사전 (National Institute of Korean Language)
  with English translations, part of speech, word type (고유어 / 한자어 / 외래어), level and pronunciation.
- **Hanja box.** For Sino-Korean words, each character with its 훈음 (e.g. 쉴 휴) and an English gloss. Click a
  character for its meanings, glyph origin, radical and stroke count.
- **Wiktionary.** Definitions and etymology, split by homograph (산 → 山, 酸, 算, 産). Korean and hanja links inside
  the entry search in the panel.
- **Examples.** Korean–English sentence pairs from Tatoeba, shortest first.
- **English search.** Type an English word to get its Korean equivalents (from Wiktionary's translation tables),
  matching KRDict entries and examples. Click an equivalent to look it up.
- **Vocabulary notes.** Create a Markdown note for the current word with frontmatter (`word`, `hanja`, `pos`,
  `type`, `level`, `pronunciation`, `english`, `tags`), definitions, a hanja table, Wiktionary glosses, examples and
  source links. Notes for English words link the Korean equivalents as `[[wikilinks]]`.
- **Inline gloss.** Replace a selected word with `휴식 (休息): rest, relaxation, break`.
- Back / forward history, an in-memory cache, and desktop and mobile support.

## Usage

| How | What it does |
|---|---|
| Ribbon icon, or the command **KoDex.o: Open panel** | Opens the panel in the right sidebar |
| Select a word → **KoDex.o: Look up selection** | Looks up the selection, or the word under the cursor |
| Right-click a selection in the editor | **Look up “…” in KoDex** and **Create vocabulary note for “…”** |
| **KoDex.o: Create vocabulary note from selection** | Looks up the word and creates its note |
| **KoDex.o: Create vocabulary note for the word in the panel** | Same, for the word currently shown (also the ⊕ button in the panel) |
| **KoDex.o: Replace selection with word (hanja): English** | Inline gloss |
| `obsidian://kodex?q=휴식` | Opens the panel on a word from anywhere (browser, other apps, links in notes) |

Commands have no default hotkeys. Assign them in **Settings → Hotkeys**.

If a note for the word already exists in the vocabulary folder, KoDex.o opens it instead of overwriting it.

### Example note

```markdown
---
word: "휴식"
hanja: "休息"
pos: "명사"
type: "한자어"
level: "초급"
pronunciation: "휴식"
english: ["rest", "break"]
tags: ["korean", "vocab"]
created: 2026-12-02
---

# 휴식 (休息)

## Definitions

1. 하던 일을 멈추고 잠깐 쉼. — *rest; break*
    The act of stopping what one is doing and taking a brief rest.

## Hanja

| Hanja | 훈음 | Meaning |
|---|---|---|
| [休](https://en.wiktionary.org/wiki/休) | 쉴 휴 | to rest |
| [息](https://en.wiktionary.org/wiki/息) | 숨쉴 식 | rest; news; interest; breath |

## Examples

- 잠시 휴식하지.
    Let's take a short break. ([Tatoeba](https://tatoeba.org/sentences/show/935717))
```

## KRDict API key

KRDict definitions need a free personal key from the National Institute of Korean Language. Without one, everything
else (hanja, Wiktionary, examples, notes) still works.

1. Go to <https://krdict.korean.go.kr/openApi/openApiInfo> (한국어기초사전 → **오픈 API**).
2. Sign up (**회원가입**) and log in. An email address is enough.
3. Apply for a key (**인증키 신청**). A short description such as "personal Korean study in Obsidian" is fine.
4. Copy the 32-character key from **인증키 관리**.
5. In Obsidian, open **Settings → KoDex.o** and paste it into **API key**.

The key is saved in your vault at `.obsidian/plugins/kodex-o/data.json`. If you sync or publish your vault
configuration, keep that file private.

## Settings

| Setting | Default | |
|---|---|---|
| API key | empty | KRDict Open API key |
| KRDict / Hanja / Wiktionary / Examples | on | Which sections the panel shows |
| Examples to fetch | 50 | Sentences requested from Tatoeba per search |
| Examples shown at first | 10 | The rest appear with **Show more** |
| Korean font / Hanja font | theme font | Any installed font family |
| Folder | `Korean/Vocabulary` | Where vocabulary notes go (created if missing) |
| Tags | `korean, vocab` | Added to each note's frontmatter |
| Examples in note | 5 | `0` leaves them out |
| Wiktionary in note | on | Adds glosses and etymology |
| Open note after creating it | on | |

## Installation

### From the community plugin list

Once the plugin is accepted: **Settings → Community plugins → Browse**, search for **KoDex.o**, then **Install** and
**Enable**.

### With BRAT

Install [BRAT](https://github.com/TfTHacker/obsidian42-brat), choose **Add beta plugin**, and enter this
repository's URL.

### Manually

1. Download `main.js`, `manifest.json` and `styles.css` from the latest
   [release](../../releases/latest).
2. Copy them to `<your vault>/.obsidian/plugins/kodex-o/`.
3. Reload Obsidian and enable **KoDex.o** in **Settings → Community plugins**.

## Development

Requires Node.js 18 or later.

```bash
npm install
npm run dev     # watch mode, rebuilds main.js on change
npm run build   # type-check and production build
```

To test in a vault, clone or symlink this folder into `<vault>/.obsidian/plugins/kodex-o/`, run `npm run dev`, and
reload Obsidian (the [Hot-Reload](https://github.com/pjeby/hot-reload) plugin does this automatically).

| File | Role |
|---|---|
| `src/main.ts` | Plugin entry: commands, editor menu, URI handler, note creation |
| `src/view.ts` | The side panel |
| `src/lookup.ts` | Runs all sources for one query and collects the hanja |
| `src/sources.ts` | Fetches and parses KRDict, Wiktionary and Tatoeba |
| `src/note.ts` | Builds the vocabulary note and inline gloss |
| `src/settings.ts` | Settings and settings tab |
| `src/sanitize.ts` | Allow-list sanitizer for Wiktionary HTML |
| `src/icon.ts` | The KoDex logo as an Obsidian icon |
| `styles.css` | Panel styles (uses Obsidian theme variables) |

### Releasing

1. `npm version patch` (or `minor` / `major`). This updates `package.json`, `manifest.json` and `versions.json`, and
   creates a git tag without a `v` prefix.
2. `git push && git push --tags`.
3. The GitHub Action in `.github/workflows/release.yml` builds the plugin and drafts a release with `main.js`,
   `manifest.json` and `styles.css`. Review and publish it.

To list the plugin in Obsidian's community directory, open a pull request on
[obsidianmd/obsidian-releases](https://github.com/obsidianmd/obsidian-releases) that adds an entry to
`community-plugins.json` with `"id": "kodex-o"`.

## Network use and privacy

KoDex.o sends the words you look up to these services, and nothing else:

- `krdict.korean.go.kr` (with your API key), only when a key is set
- `en.wiktionary.org`
- `api.tatoeba.org`

There is no telemetry. Responses are cached in memory for 6 hours and cleared when Obsidian closes, or with
**Settings → KoDex.o → Clear cache**.

## Data sources and credits

- [KRDict 한국어기초사전 / 한국어-영어 학습사전](https://krdict.korean.go.kr/), National Institute of Korean Language
- [Wiktionary](https://en.wiktionary.org/), CC BY-SA 4.0
- [Tatoeba](https://tatoeba.org/), CC BY 2.0 FR

KoDex.o is a personal study tool and isn't affiliated with any of these projects or with Naver.

## License

[MIT](LICENSE)
