# contrastfix

![contrastfix: Unreadable colours, and the nearest one that works](docs/cover.svg)

**The grey text looks elegant on your screen and is unreadable on everyone else's.**

[Русская версия](README.ru.md)

AI-made pages love `#9ca3af` on white and white text on light violet. contrastfix reads the CSS, finds text and background colours that meet on one element, measures them by WCAG 2.2, and prints the nearest colour that passes: same hue, only the lightness moves.

```console
$ npx github:cacawaca/contrastfix styles.css
styles.css
  FAIL 4: .card [dark]
       #333333 on #18181b (--surface)  1.40:1, needs 4.5:1
       text       -> #818181  (4.55:1, only here: another pair with this value needs a different one)
  FAIL 5: .hint
       #9ca3af (--muted) on #ffffff (--surface)  2.54:1, needs 4.5:1
       text       -> #707782  (4.52:1, only here: another pair with this value needs a different one)
  FAIL 6: .btn
       #ffffff on #8b5cf6 (--accent)  4.23:1, needs 4.5:1
       background -> #8757f1  (4.50:1)
  FAIL 6: .btn:hover
       #ffffff on #a78bfa  2.72:1, needs 4.5:1
       background -> #8164cf  (4.51:1)
  MAYBE 8: .badge
       #22c55e on #22c55e1a  2.09:1, needs 4.5:1, if it sits on the page background #ffffff

7 colour pairs, 4 fail WCAG AA, 1 may fail.
```

Line 4 is the kind of bug that is easy to miss: the dark theme changes `--surface`, but `.card` keeps its dark text. No dependencies, no network, and your files are never changed.

## Usage

Needs Node.js 20 or newer.

```bash
npx github:cacawaca/contrastfix "#777" "#fff"     # text, background
npx github:cacawaca/contrastfix src/              # .css, .html, .vue, .svelte, .astro
npx github:cacawaca/contrastfix tokens.json       # pairs you list yourself
```

Colours can be hex, named, `rgb()`, `hsl()`, `hwb()`, `oklab()` or `oklch()`, with alpha. A token file looks like this; references also work with the W3C design tokens format (`$value`):

```json
{ "gray": { "500": "#8a8f98" }, "pairs": [{ "name": "caption", "text": "{gray.500}", "background": "#fff" }] }
```

## What it understands in CSS

- Custom properties with fallbacks and cycles, `@theme`, nesting, `@layer`, `!important`.
- Rules with the same selector are combined, so `.btn:hover` that changes only the background is checked with the text colour of `.btn`. The same goes for media queries and `::placeholder`.
- `.card .hint` that sets only a text colour is measured on the background of `.card`. Something in between could have its own background, so a failure there is `MAYBE`.
- Dark and named themes: `prefers-color-scheme`, `.dark`, `[data-theme=...]`, `@variant dark`.
- Token names that promise a pair, as in shadcn/ui and Material: `--primary-foreground` on `--primary`, `--on-primary` on `--primary`.
- Large text (24px, or 18.66px bold; `h1` to `h3` by default) needs 3:1 instead of 4.5:1.

If one variable is used in several pairs, the suggested value passes in all of them when such a value exists. It is written in your notation (`oklch()`, or bare `215 16% 47%` for `hsl(var(--x))`), and the ratio is computed from the rounded value you will paste.

`MAYBE` means the result depends on something CSS alone does not show, such as what is behind a translucent background. It does not change the exit code.

## Options

| Option | Effect |
| :- | :- |
| `--level aaa` | require 7:1 (4.5:1 for large text) |
| `--large` | two colours: treat the text as large |
| `--on "var(--bg)"` | also check rules that set only a text colour, against this background |
| `--all` | list passing pairs and rules that could not be checked |
| `--json` | machine-readable output |
| `/* contrastfix: ignore */` | inside a rule or right above it: skip the rule |

Exit codes: 0 every checked pair passes, 1 a pair fails, 2 bad usage or unreadable input.

## Limits

- It reads CSS, not the rendered page. A text colour in one rule and a background in an unrelated one are not connected. Utility classes in markup (`text-gray-400 bg-white`) and inline styles are not read.
- Text over images and gradients is not checked; `--all` lists such rules.
- `color-mix()`, relative colours, `lab()`, `lch()` and `color()` are skipped. Sass and Less must be compiled first.
- `opacity` is ignored, and `em` is taken as 16px.
- Only text contrast is checked, not borders and icons (WCAG 1.4.11).

## Related

[axe-core](https://github.com/dequelabs/axe-core) and Lighthouse measure the page in a real browser, so they see inheritance and layout. Use them when you can open the page. contrastfix is for the step before: a stylesheet or a token file, every theme and hover state at once, with a replacement colour.

<!-- family -->
## More tools

Small, no dependencies, one job each.

| | |
| :- | :- |
| **Saving tokens** | [bigreads](https://github.com/cacawaca/bigreads) · [cachebreak](https://github.com/cacawaca/cachebreak) · [codeskim](https://github.com/cacawaca/codeskim) · [ctxbill](https://github.com/cacawaca/ctxbill) · [jsonslim](https://github.com/cacawaca/jsonslim) · [schemabrief](https://github.com/cacawaca/schemabrief) · [abbench](https://github.com/cacawaca/abbench) |
| **Design** | [a11ypeek](https://github.com/cacawaca/a11ypeek) · [darkgap](https://github.com/cacawaca/darkgap) · [design-direction](https://github.com/cacawaca/design-direction) · [huekit](https://github.com/cacawaca/huekit) · [offgrid](https://github.com/cacawaca/offgrid) · [sloplook](https://github.com/cacawaca/sloplook) · [spriteproof](https://github.com/cacawaca/spriteproof) |
| **Safety** | [hiddenink](https://github.com/cacawaca/hiddenink) · [redactpipe](https://github.com/cacawaca/redactpipe) · [skillguard](https://github.com/cacawaca/skillguard) · [staylane](https://github.com/cacawaca/staylane) |
| **Code and agents** | [shiftbook](https://github.com/cacawaca/shiftbook) · [agentsync](https://github.com/cacawaca/agentsync) · [diffdesk](https://github.com/cacawaca/diffdesk) · [envgap](https://github.com/cacawaca/envgap) · [ghostimport](https://github.com/cacawaca/ghostimport) · [handoff](https://github.com/cacawaca/handoff) · [lazyscan](https://github.com/cacawaca/lazyscan) · [realapi](https://github.com/cacawaca/realapi) · [truexit](https://github.com/cacawaca/truexit) · [winwise](https://github.com/cacawaca/winwise) |
| **Building AI apps** | [anytoken](https://github.com/cacawaca/anytoken) · [fakellm](https://github.com/cacawaca/fakellm) · [jsonmend](https://github.com/cacawaca/jsonmend) · [mcpcheck](https://github.com/cacawaca/mcpcheck) · [mdchunk](https://github.com/cacawaca/mdchunk) · [minieval](https://github.com/cacawaca/minieval) · [sturdyfetch](https://github.com/cacawaca/sturdyfetch) |
| **Text and data** | [csvpeek](https://github.com/cacawaca/csvpeek) · [deslop](https://github.com/cacawaca/deslop) · [i18ngap](https://github.com/cacawaca/i18ngap) · [keepaccents](https://github.com/cacawaca/keepaccents) · [readmeproof](https://github.com/cacawaca/readmeproof) · [texttraps](https://github.com/cacawaca/texttraps) · [srtcheck](https://github.com/cacawaca/srtcheck) |
<!-- /family -->

## License

MIT
