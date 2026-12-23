# contrastfix

![contrastfix: нечитаемые цвета и ближайшая замена](docs/cover.svg)

**Серый текст красиво смотрится на вашем экране, а остальные его просто не могут прочитать.**

[English version](README.md)

Страницы, собранные с помощью ИИ, любят `#9ca3af` на белом и белый текст на светло-фиолетовом. contrastfix читает CSS, находит цвета текста и фона, которые встречаются на одном элементе, измеряет контраст по WCAG 2.2 и предлагает ближайший подходящий цвет: оттенок тот же, меняется только светлота.

```console
$ npx github:cacawaca/contrastfix styles.css
styles.css
  FAIL 4: .card [dark]
       #333333 on #18181b (--surface)  1.40:1, needs 4.5:1
       text       -> #818181  (4.55:1, only here: another pair with this value needs a different one)
  FAIL 6: .btn
       #ffffff on #8b5cf6 (--accent)  4.23:1, needs 4.5:1
       background -> #8757f1  (4.50:1)
  MAYBE 8: .badge
       #22c55e on #22c55e1a  2.09:1, needs 4.5:1, if it sits on the page background #ffffff
```

(Вывод сокращён, полный есть в английской версии.)

В строке 4 ошибка, которую легко пропустить: тёмная тема меняет `--surface`, а текст в `.card` остаётся тёмным. Зависимостей нет, в сеть программа не ходит, ваши файлы не меняет.

## Запуск

Нужен Node.js 20 или новее.

```bash
npx github:cacawaca/contrastfix "#777" "#fff"     # текст, фон
npx github:cacawaca/contrastfix src/              # .css, .html, .vue, .svelte, .astro
npx github:cacawaca/contrastfix tokens.json       # пары, которые вы перечислили сами
```

Цвета: hex, имена, `rgb()`, `hsl()`, `hwb()`, `oklab()`, `oklch()`, в том числе с прозрачностью. Файл с токенами выглядит так (ссылки работают и с форматом W3C, где значение лежит в `$value`):

```json
{ "gray": { "500": "#8a8f98" }, "pairs": [{ "name": "caption", "text": "{gray.500}", "background": "#fff" }] }
```

## Что он понимает в CSS

- Переменные с запасными значениями и циклами, `@theme`, вложенность, `@layer`, `!important`.
- Правила с одинаковым селектором складываются. Если `.btn:hover` меняет только фон, он проверяется с цветом текста из `.btn`. Так же с медиазапросами и `::placeholder`.
- Если `.card .hint` задаёт только цвет текста, он измеряется на фоне `.card`. Между ними может быть свой фон, поэтому ошибка здесь помечается как `MAYBE`.
- Тёмная и именованные темы: `prefers-color-scheme`, `.dark`, `[data-theme=...]`, `@variant dark`.
- Имена токенов, которые обещают читаемую пару, как в shadcn/ui и Material: `--primary-foreground` на `--primary`, `--on-primary` на `--primary`.
- Крупному тексту (24px или 18.66px жирным; `h1`-`h3` по умолчанию) достаточно 3:1 вместо 4.5:1.

Если переменная участвует в нескольких парах, предлагается значение, которое подходит всем сразу, когда такое есть. Оно записано так же, как у вас (`oklch()` или `215 16% 47%` для `hsl(var(--x))`), а контраст посчитан уже по округлённому значению.

`MAYBE` значит, что по одному CSS ответить нельзя: например, неизвестно, что лежит под полупрозрачным фоном. На код возврата это не влияет.

## Параметры

| Параметр | Что делает |
| :- | :- |
| `--level aaa` | требовать 7:1 (4.5:1 для крупного текста) |
| `--large` | для двух цветов: считать текст крупным |
| `--on "var(--bg)"` | проверить на этом фоне и правила, где задан только цвет текста |
| `--all` | показать прошедшие пары и то, что проверить не удалось |
| `--json` | вывод для программ |
| `/* contrastfix: ignore */` | внутри правила или прямо над ним: пропустить правило |

Коды возврата: 0 все проверенные пары проходят, 1 есть ошибки, 2 неверный вызов или файл не читается.

## Ограничения

- Читается CSS, а не готовая страница. Цвет текста из одного правила и фон из другого, никак с ним не связанного, вместе не сойдутся. Классы в разметке (`text-gray-400 bg-white`) и атрибуты `style` не читаются.
- Текст поверх картинок и градиентов не проверяется, такие правила показывает `--all`.
- `color-mix()`, относительные цвета, `lab()`, `lch()` и `color()` пропускаются. Sass и Less сначала нужно скомпилировать.
- `opacity` не учитывается, `em` считается равным 16px.
- Проверяется только текст, без рамок и иконок (WCAG 1.4.11).

## Похожее

[axe-core](https://github.com/dequelabs/axe-core) и Lighthouse измеряют страницу в настоящем браузере и видят наследование. Если страницу можно открыть, берите их. contrastfix нужен раньше: когда есть только стили или файл токенов и хочется сразу проверить все темы и состояния и получить цвет на замену.

<!-- family -->
## Другие инструменты

Маленькие, без зависимостей, каждый делает одно дело.

| | |
| :- | :- |
| **Экономия токенов** | [bigreads](https://github.com/cacawaca/bigreads) · [cachebreak](https://github.com/cacawaca/cachebreak) · [codeskim](https://github.com/cacawaca/codeskim) · [ctxbill](https://github.com/cacawaca/ctxbill) · [jsonslim](https://github.com/cacawaca/jsonslim) · [schemabrief](https://github.com/cacawaca/schemabrief) · [abbench](https://github.com/cacawaca/abbench) |
| **Дизайн** | [a11ypeek](https://github.com/cacawaca/a11ypeek) · [darkgap](https://github.com/cacawaca/darkgap) · [design-direction](https://github.com/cacawaca/design-direction) · [huekit](https://github.com/cacawaca/huekit) · [offgrid](https://github.com/cacawaca/offgrid) · [sloplook](https://github.com/cacawaca/sloplook) · [spriteproof](https://github.com/cacawaca/spriteproof) |
| **Безопасность** | [hiddenink](https://github.com/cacawaca/hiddenink) · [redactpipe](https://github.com/cacawaca/redactpipe) · [skillguard](https://github.com/cacawaca/skillguard) · [staylane](https://github.com/cacawaca/staylane) |
| **Код и агенты** | [shiftbook](https://github.com/cacawaca/shiftbook) · [agentsync](https://github.com/cacawaca/agentsync) · [diffdesk](https://github.com/cacawaca/diffdesk) · [envgap](https://github.com/cacawaca/envgap) · [ghostimport](https://github.com/cacawaca/ghostimport) · [handoff](https://github.com/cacawaca/handoff) · [lazyscan](https://github.com/cacawaca/lazyscan) · [realapi](https://github.com/cacawaca/realapi) · [truexit](https://github.com/cacawaca/truexit) · [winwise](https://github.com/cacawaca/winwise) |
| **Разработка ИИ-приложений** | [anytoken](https://github.com/cacawaca/anytoken) · [fakellm](https://github.com/cacawaca/fakellm) · [jsonmend](https://github.com/cacawaca/jsonmend) · [mcpcheck](https://github.com/cacawaca/mcpcheck) · [mdchunk](https://github.com/cacawaca/mdchunk) · [minieval](https://github.com/cacawaca/minieval) · [sturdyfetch](https://github.com/cacawaca/sturdyfetch) |
| **Тексты и данные** | [csvpeek](https://github.com/cacawaca/csvpeek) · [deslop](https://github.com/cacawaca/deslop) · [i18ngap](https://github.com/cacawaca/i18ngap) · [keepaccents](https://github.com/cacawaca/keepaccents) · [readmeproof](https://github.com/cacawaca/readmeproof) · [texttraps](https://github.com/cacawaca/texttraps) · [srtcheck](https://github.com/cacawaca/srtcheck) |
<!-- /family -->

Лицензия: MIT
