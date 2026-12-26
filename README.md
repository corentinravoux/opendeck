# opendeck

[![tests](https://github.com/corentinravoux/opendeck/actions/workflows/tests.yml/badge.svg)](https://github.com/corentinravoux/opendeck/actions/workflows/tests.yml)

Free local HTML slide editor, in the spirit of slides.com — https://github.com/corentinravoux/opendeck

- **Decks:** each deck is a folder holding an `index.html` that opens in any browser, a `media/`
  folder with its images, and a small runtime.
- **Editing:** the editor runs in a desktop window. Maths is typeset with KaTeX.
- **Images and videos:** an image or a video dropped onto a slide is saved into the deck's folder.
- **Export:** HTML and PDF.

Status: **alpha.** The clean-room rules are in [CLEANROOM.md](CLEANROOM.md).

## Using it

`opendeck` opens the editor window (`opendeck install-desktop` adds it to the application menu);
`opendeck serve --browser` opens the same editor in your browser.

- **Decks:** every deck in your decks folder, by year. Hover a deck and click Duplicate to start a
  new deck from it (slides and images are copied; the copy is filed under this month), or Rename
  to retitle it. Edits save automatically; Ctrl+S also
  records a version in the history (History panel: view or restore any version).
- **Blocks:** click, Shift-click or drag a frame to select; drag to move, handles to resize and
  rotate. Moved or resized blocks snap to the edges and centres of the other blocks and of the
  slide, with blue guides (hold Alt to move freely; the Snap box under the slide turns it
  off). Arrow keys nudge; Tab / Shift+Tab select the next / previous block; Ctrl+D duplicates;
  Ctrl+G groups; Ctrl+L locks a block in place (it is then skipped by clicks and frames; unlock it
  from Layers or the right-click menu); Ctrl+O switches the side panel to the layers.
- **Right-click** a block (or Shift+F10): one menu, no submenus: cut, copy, paste, duplicate,
  delete, bring to front / forward, send backward / to back, centre on the slide, align and space
  evenly several blocks (rows of icon buttons), group, lock, copy and paste style (Ctrl+Alt+C /
  Ctrl+Alt+V), replace an image.
- **Layout:** the bar at the top has All decks (the arrow), the deck title and its save state, Media,
  the slide's HTML, Record a version (Ctrl+S), Undo/Redo, Show (the slides as they are presented),
  Export, and a menu (…) for the rest. The column on the left adds text, code, maths, images, videos
  and shapes, and draws with the pen, lines and arrows. The slides run along the bottom, with
  New/Duplicate/Delete on their left. The right panel has three tabs: Design (the selected block),
  Layers and History. Its number fields (size, opacity, rotation, spacing, position…) also slide:
  drag one sideways, or click it to type.
- **Text:** double-click to type. The floating toolbar styles the selection (with only a caret:
  the word, or the paragraph for line spacing): font, size in px, line spacing (type any value),
  colour, bold/italic/underline, lists, alignment, links, and under More: strikethrough, sub/
  superscript, inline code, list levels, remove formatting. Tab / Shift+Tab nest list items (each
  level has its own bullet); aligning a list moves the whole list. The Design tab styles the whole box: font, size, colour, background,
  alignment, line and paragraph spacing, and "Clean up the formatting". Enter starts a paragraph,
  Shift+Enter a line break; pasted text takes the look of the text around it (Ctrl+Shift+V: plain
  text). Inline maths: `$ … $` or `\( … \)`.
- **Code:** the Code block, typed in place and highlighted (Python, shell, C/C++, Fortran, Julia,
  R, …): Tab indents, Enter keeps the indentation. Themes Paper (white slides), Ink (dark and photo
  slides) and Bare; line numbers, a frame with the language or a file name, highlighted lines
  ("3-5, 8"). Text boxes that hold code typed as `<pre>` convert to code blocks.
- **Maths:** double-click a maths block and type LaTeX; it renders as you type (KaTeX).
- **Images:** drop or paste them onto a slide, or pick from the images of all your decks. Each
  image is saved into the deck's `media/` folder. The Design tab crops or replaces them.
- **Videos:** the Video tool, or drop a WebM / MP4 on a slide: it fills the slide. A video plays
  muted from its start each time its slide is shown, and stops on its last frame (Loop: off). The
  Design tab sets its poster (shown before playback) and its print image (shown in PDFs; the
  poster if none, else the clip's last frame).
- **Lines, arrows, drawing:** L, A and P, then drag on the slide.
- **Slides:** new, duplicate, delete, drag to reorder in the strip at the bottom. Copy blocks or slides (Ctrl+C) and paste
  them into another deck (Ctrl+V): their images come along.
- **Zoom:** `+`, `−`, `0` (fit), or Ctrl + mouse wheel.
- **Deck:** click its title to rename it. Renaming a deck also renames its folder to match the new
  title (`YYYY-MM_<slug>`, same month), and its history follows it. HTML (Alt+Shift+H) edits the current slide's
  source. The menu (…) also renames the deck, shows its folder, or moves it to `.trash/` in your decks
  folder.
- **Theme:** the sun/moon button of the list, or the menu (…) of a deck, switches the editor between
  light and dark. The slides do not change.
- **Export:** PDF, HTML folder, HTML zip or one self-contained HTML file (videos included, so it
  can be large), into any folder outside the decks folder (the dialog starts in `export_root`).

## Install

```bash
pip install -e ".[dev]"          # Python >= 3.11
(cd web && npm ci && npm run build)   # builds the deck runtime into src/opendeck/_web/
```

PDF export and migration use Playwright with the system Google Chrome (`channel="chrome"`).
No browser download is needed (`playwright install` is not required).

## Configuration

`~/.config/opendeck/config.toml` is optional. These are the defaults:

```toml
decks_root  = "~/Documents/Slides/decks"          # one folder per deck
export_root = "~/Documents/Slides"                # where the export dialog opens by default
mirror_root = "~/.local/share/opendeck/history"   # git history of each deck's index.html
slidescom_user = ""                               # only for `opendeck migrate fetch`
mirror_media = false                              # true: the history keeps each deck's media too
```

Everything stays on your machine: the history is a local git repository that opendeck never
pushes. Publishing (below) is off unless you configure it.

## Publishing (optional)

To put some talks online as a website (for instance GitHub Pages), set a git remote:

```toml
publish_remote  = "git@github.com:you/talks.git"  # turns publishing on
publish_title   = "Talks"                         # heading of the list of talks
publish_exclude = ["*_playground"]                # never published, even if made public
publish_lfs     = false                           # true: media in Git LFS (needs git-lfs)
```

With `publish_lfs = true` the media go to Git LFS, which GitHub Pages does not serve from a
branch: the snapshot then carries a GitHub Actions workflow that pulls them and deploys the site
(Settings, Pages, Source: GitHub Actions). Its LFS objects are cached between deploys.

Instead of (or as well as) a git remote, the site can be deployed to Cloudflare as the static
assets of a Worker (free plan: up to 20,000 files, 25 MiB each). Only files whose content changed
are uploaded, so editing one deck sends that deck alone:

```toml
publish_cloudflare = "my-talks"                   # served at https://my-talks.<account>.workers.dev
```

It needs Node.js; log in once with `npx wrangler login`. The deploy is refused if the site holds a
deck that is not public, and dotfiles are left out of it.

Every deck is **private** until you make it public: with publishing on, the word Private or
Public under each deck of the list switches it (or `opendeck visibility <deck> public|private`). Then:

```bash
opendeck publish            # snapshot the public decks and push them
opendeck publish --no-push  # build the snapshot only
```

The snapshot is a separate branch of the history repository: a list of talks (`index.html`) and,
for each public deck, a self-contained folder (page, runtime, the media it uses) that opens on its
own. Its `.gitignore` ignores every deck folder except the public ones; opendeck rewrites it only
when a deck changes visibility or a public deck is renamed. Before pushing, opendeck checks that
the snapshot holds no other folder and refuses otherwise. The history of every edit is never
pushed. For GitHub Pages: repository Settings, Pages, deploy from branch `main`, folder `/`.

## Moving decks out of slides.com

1. Start Chrome with its own profile and a local debugging port, then log in to slides.com in it:

   ```bash
   google-chrome --user-data-dir=/tmp/od-profile --remote-debugging-port=9222 \
                 --remote-debugging-address=127.0.0.1 https://slides.com/users/sign_in
   ```

2. Do a dry run on a throwaway deck. It logs every request that would change something:

   ```bash
   opendeck migrate fetch --only <throwaway-deck> --dry-run --pause 0 --out /tmp/dry
   ```

3. Read `/tmp/dry/requests.log`, then run the batch, allowing only the export endpoint:

   ```bash
   opendeck migrate fetch --allow '^https://slides\.com/api/v1/decks/\d+/exports\.json$'
   opendeck migrate import      # inbox -> <decks_root>/YYYY-MM_<slug>/
   opendeck migrate census      # what the decks contain
   opendeck regress             # our PDF vs the slides.com PDF, per page
   ```

4. Close that Chrome and delete its profile folder, which holds your login cookie.

## Export

```bash
opendeck export pdf  <deck> --out <folder>
opendeck export html <deck> --out <folder> [--zip | --single]
```

## Tests

```bash
python -m pytest -q
OPENDECK_EXAMPLES=/path/to/unpacked/exports python -m pytest -q   # also the real-deck tests
```

## Credits

Interface type: Barlow and IBM Plex Mono (SIL OFL). Icons: Phosphor (MIT).
