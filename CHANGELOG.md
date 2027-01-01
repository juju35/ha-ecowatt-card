# Changelog

## 1.5.0 - 2027-01-01

### Features
- **`animations: false`**: stops everything that moves in one card, its animations and its transitions, and keeps its states and its buttons. In YAML and in the visual editor, for the full card and the mini card. Nothing changes without it, and the reduced motion setting of the system still stops them everywhere.

### Performance
- The JavaScript files of the release are minified: they are about a quarter smaller, so dashboards download and read them faster. Nothing else changes.

## 1.4.3 - 2026-12-27

### Fixes
- With the classic header (`illustration: false`), a page scrolled to its end no longer moves up when the card is drawn again.
- When a value changes, the card is updated in place instead of being written again: hover, focus, scroll and animations are kept.

## 1.4.2 - 2026-12-26

### Fixes
- The dashboard no longer jumps back up when the card is drawn again.
- The keyboard focus stays on its button when the card is drawn again.

## 1.4.1 - 2026-12-25

### Fixes
- The icon of the current level is centred in the middle of the dial, in both cards.

## 1.4.0 - 2026-12-24

### Features
- **Japan (でんき予報)**, chosen with `source: denki_yoho` (**Source** in the visual editor; the card never switches on its own): the cards find the Japan sensors of the éCO2mix fork (by platform and translation key, grouped by device) and show them like the French signal, with the utilization rate in % added: "Normal · 87 %" in the hero, "Today: normal, peak 89 % (5 – 6 PM)" and "Tomorrow: tight grid, peak 94 %" in the lines, the rate in each hour's tooltip, and for tomorrow, whose hours are not published, a strip at the peak's level with its note. Levels follow TEPCO's thresholds (92 % tight, 97 % very tight) and the third level reads **Very tight** instead of power cuts, in every language. The new `area` option (in the visual editor too) picks the zone when there are several; the subtitle shows the update time of the CSV. Without `source: denki_yoho` the French card is unchanged, even with the Japan sensors installed.
- **Japanese** (`ja`, 日本語): the cards and their visual editors, with TEPCO's wording for the levels (安定的, 厳しい, 非常に厳しい).
- The card is listed for Japan as well as France in the Marketplace.

## 1.3.0 - 2026-12-22

### Features
- The cloud of the illustrated header is redrawn in relief, day and night: rounded puffs, a light edge and a soft shade.

## 1.2.8 - 2026-12-12

### Fixes
- **The cards no longer stay in English on the first opening of the app**: only English ships in the bundle, every other language is fetched when a card first needs it, and the cards are redrawn once it is in. That redraw only reached the cards attached to the page, while Home Assistant builds a view's cards and gives them their state before attaching them (one by one in the masonry view, and a cached view keeps them detached): a card drawn in English meanwhile kept English until the page was reloaded. Every card and visual editor configured so far is now redrawn, attached or not; the visual editor sets its labels and lists again once the translations are in; the language picked in Home Assistant's profile is fetched at start-up even when the page does not show it yet; and a language file that fails to load (a cold start, a network hiccup) is fetched again a few times, with a growing delay.

## 1.2.7 - 2026-12-10

### Fixes
- Status pill: placed again whenever the card's width changes, even by a fraction of a pixel. The width was rounded, so a card crossing a CSS breakpoint by a quarter of a pixel kept the old placement, the title cut beside the label.

## 1.2.6 - 2026-11-27

### Fixes
- Idle states use the theme's secondary text colour (`--secondary-text-color`), like every ha-* card.

## 1.2.5 - 2026-11-24

### Maintenance
- The card source is split into ES modules: `src/` (entry `src/index.js`), cut at its sections, with the translations in one file per language (`i18n/<lang>.js`). `scripts/bundle.mjs` concatenates them back, in their original order, into the same single file and per-language files as before; the tests evaluate that bundle.

## 1.2.4 - 2026-11-22

### Performance
- Card picker: the previews are back (`preview: true`), and light. Each card's preview is drawn only once it scrolls into view of Home Assistant's card picker, which otherwise builds the preview of every card at once: until then it holds Home Assistant's state (no render, no history request, no animation). On a dashboard or in the card editor the card is drawn as before.

## 1.2.3 - 2026-11-22

### Performance
- Card picker: the cards no longer ask Home Assistant for a live preview (`preview: false` in `window.customCards`). The picker drew every card at once (history requests, animations), which made the list slow to open; it now shows each card's description instead.

## 1.2.2 - 2026-11-20

### Fixes
- My EcoWatt by RTE calendar: an all-day event is read on its local day (it was read as UTC midnight), and an answer to an earlier request (the calendar or the configuration changed meanwhile) no longer replaces the current events.
- Visual editor: `days` written as objects (`entity` + `attribute`) is no longer shown in the entity picker, which would have dropped the attributes; it stays YAML only.

### Maintenance
- CI: the validate job caches the npm downloads (`setup-node` with `cache: npm`).
- The commit-msg hook works again (the commitlint config is an ES module, as `package.json` declares).
- Unused calendar timer removed; the pending status pill frame is cancelled when the card leaves the page.
- README: `show_subtitle` applies to both cards (the mini card's detail view).

## 1.2.1 - 2026-11-18

### Fixes
- Illustrated header: `auto` now follows the Home Assistant theme alone — a light theme keeps the day picture after sunset, a dark theme still shows the night one.

## 1.2.0 - 2026-11-17

### Features
- Animated illustrated header on the full and mini cards (90 px): the title on the sky, the grid at the right (wind turbines, pylons, power line) over a lawn strip. The pulse along the line takes the level's colour (teal, green, orange, red), the turbines slow down as the grid tightens and stop during cuts, and a beacon blinks on the middle pylon when the grid is tight or cut. The header icon takes the colour of the status pill (the worst level of today and tomorrow, grey when unknown).
- Status pill on the title line, right after the title only when the whole title and its whole label fit there, otherwise on its own line under the subtitle (then kept to one line), and only its dot when even that does not fit in the banner or the card is 200 px wide or less (measured on the rendered card, so that it fits in every language); "No data" when nothing is published yet. The mini card's detail button is a 24 px round glass button in the top right corner of the header.
- Night picture after sunset (`sun.sun`) or with the dark theme, forced with the new `illustration_theme` option (`auto`, `day`, `night`); `illustration: false` keeps the classic header. Both options are in the visual editors.
- Night picture with the dark theme even while the sun is up

## 1.1.0 - 2026-11-16

### Features
- New look, in line with the other cards: a 24-hour dial of today (each hour in its level's colour, the hand on the current hour, the level now in the middle) beside the level in large and its lines.
- The hours become a 4-day forecast grid, one row a day with a legend of the levels shown, in a single `forecast` section (the `today`, `tomorrow` and `next_days` sections are gone from `collapsed`).
- Mini card: a small dial of today beside the lines, above the strip of the day to watch.

### Fixes
- My EcoWatt by RTE as set up by default (only today's day sensor): tomorrow and the next days now come from its calendar of downgraded levels.
- ecowatt: renamed day sensors are found by their name (Aujourd'hui, Demain, J+2, J+3).

## 1.0.0 - 2026-11-16

First release.

### Features
- **EcoWatt Card** (`custom:ecowatt-card`): the level now in a medal (low-carbon, normal, tight grid, power cuts), today's and tomorrow's 24 hours as bars with the current hour outlined, the tight hours in words, the next tight period and the next days as tiles; collapsible sections.
- **EcoWatt Mini Card** (`custom:ecowatt-mini-card`): compact view with today, tomorrow, the next tight period and the hours of the day to watch; the detail button switches to the full card.
- Levels from My EcoWatt by RTE (day and hourly sensors, and its calendar of tight hours), ecowatt (hourly attributes) and MyElectricalData (MQTT sensors with their forecast), found through the entity registry; any sensor in `days`.
- Animations while the grid is tight (a wave out of the medal, the current hour pulsing) and during power cuts (the medal's icon blinking); tight and cut hours hatched, told apart without the colours.
- Visual editor for both cards; light and dark themes; 22 languages, English in the bundle and every other language in its own file loaded on demand.
