# Changelog

## 4.2.3

- Distinguish placeholder text from entered values with dedicated palette colors.

- Improve themed form text, focus indicators, placeholders and select menu contrast.

## 4.2.2

- Share portrait, ruby and merged-message style sources between live chat and standalone HTML logs.
- Load system-specific styles only when needed, preserving order and preventing duplicate loads.
- Name transition properties explicitly to avoid unintended layout/font animations.
- Separate settings/fonts, Actor grid and narrator presentation while preserving existing settings, stored data and public API entry points.

## 4.2.1

- Fix native dialog button text, hover and focus colors when core and client themes differ; preserve transparent utility icons and playback states.

## 4.2.0

- Add individual message deletion confirmation with Yes/No and an optional client-only 60-second confirmation bypass.
- Keep permissions and duplicate-click protection; cancellation, failed deletion and refresh do not enable or retain the bypass.

## 4.1.1

- Improved button UI when a theme is applied.

## Existing system integration notes

- Add an independent `lichsoma-ordem` adapter using the system's public presentation contract, separate from original OP support.
- Apply all four chat palettes through public card variables, retaining native card geometry, icon/name headers, buttons and visibility.
- Add independent client card heading/body fonts and connect native dice to the existing shared dice webfont setting, including immediate updates.
- Include allowlisted system payload CSS and the same font/palette rules in standalone HTML logs without copying raw flags or secret snapshots.
- Exclude LichSOMA Ordem system dialogs from the generic window skin and terminal overlay so sheet/dialog themes stay independent.
- Add unit, isolated browser and explicit disposable-world integration checks; no game rule or system runtime changes.

## 4.1.0

- Match sidebar directory separators to all four theme palettes with a subtle 1px solid line, including detached directories.
- Add Ordem Paranormal card/roll presentation for all four existing chat themes, including a padded roll-title band for merged messages.
- Add independent client OP card heading/body font settings; transfer old Interface card fonts once without overwriting explicit new values.
- Preserve native OP postprocessing during standalone HTML export and render-limiter history restoration through Foundry's compatibility dispatcher.
- Include OP styles/fonts in exported logs and give additional-CSS extensions separate style blocks for valid leading font imports.
- Keep sheets/dialogs, native rules/actions/permissions, plain narration and foreign structured payloads outside the adapter.
- Add font/migration/render-dispatch tests and document isolated browser/export verification and live-test limits.
