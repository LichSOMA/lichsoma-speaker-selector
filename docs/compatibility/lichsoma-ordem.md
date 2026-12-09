# LichSOMA Ordem

Version 4.2.0 adds an independent `lichsoma-ordem` adapter. It does not activate
the original `ordemparanormal` adapter or reuse its saved font preferences.
The system must expose version 1 of `game.system.api.ui`.

## Ownership

The system retains card layout, icon/name headers, buttons, results, listeners,
visibility and every rule calculation. The adapter uses the system's public
`isNativeChatPayload` and `decorateChatPresentation` methods, adds explicit
message/dice classes, and maps public `--ordem-card-*` theme variables. It reads
rendered, permitted content; it does not resolve actor/item UUIDs or export raw
flags, automation records or secret snapshots. Plain, external, hidden and
unrecognized messages are excluded. The generic speaker, portrait and merge
pipeline remains active. System sheets and `ordem-dialog` windows retain their
own appearance settings; the generic module window skin excludes those dialogs.

## Fonts

Two independent client menus configure **LichSOMA Ordem — Card heading font**
and **Card body font** (`ordemCardHeadingFontCSS`, `ordemCardBodyFontCSS`). Use
font-only `@font-face` / `@import` definitions and a `.lichsoma-webfont-settings`
rule with `font-family`, `font-weight`, `font-style` and optional
`font-variation-settings`. Authored ordinary selectors and non-font properties
are not applied. The pure CSS profile reader is shared with the original OP
font module; its adapter, migration and settings are not imported.

Dice use the existing world setting **Chat Dice Webfont CSS**
(`chatDiceWebfontCSS`). No duplicate dice setting is registered. Changes refresh
native dice immediately, including rolls decorated before core classification.
An empty role returns to that role's theme default; a chosen body font does not
become a heading or dice font. No sheet font is inherited or copied.

## Themes and HTML logs

All four existing chat themes apply to owned cards: Simple Dark, Simple Light,
Terminal Green and Terminal Red. The adapter owns palette/font application,
not a second card frame or another copy of card geometry. Hidden and disabled
states remain authoritative.

The final native system render hook handles live messages. The same preparation
runs on detached historical export elements before generic classification.
Export includes the two allowlisted public system payload styles
(`css/ui-foundation.css`, `css/chat-cards.css`), adapter palettes, and active
heading/body/shared-dice font profiles. Each extension retains its own style
block, so leading font imports remain valid. The selected export palette is
chosen by the exported body's theme class, independently of the live palette.

Foundry's visible-message filtering and system audience projections determine
what each viewer can export. GM logs may contain permitted secret information;
player projections must exclude GM-only messages and unrevealed HP balances.
The existing HTML save button remains GM-only. Native player tests exercise
the permitted detached export rendering path without expanding that permission.

## Verification scope

The isolated browser suite covers fourteen native card/roll layouts, all four
themes, live/export ordering, eight independent font combinations, original
button identity/click listeners, hidden/disabled state, narrow generic/foreign
exclusions, text contrast and horizontal overflow at a 286px message width.
It exercises the actual system decorator and module classifier/font/export-CSS
functions. Native baseline tests are explicit in
`tests/lichsoma-ordem-live.mjs`; the module never imports or executes that file
on startup. Final test evidence is recorded in the workspace review report.

This scope does not establish compatibility with every third-party module,
every remote font provider or the entire future content catalogue.

Verified on Foundry 14.361: 27 unit checks, 5,224 isolated UI checks,
151 GM presentation/execution checks, 23 player projection checks,
5 native sheet/dialog isolation checks, and 7 cleanup/preservation checks passed.
The actual GM HTML Blob was generated through the standard save button and
rendered independently with all three custom font roles retained. Baseline
BarBrawl and Quench stayed enabled while Speaker Selector was added; optional
Taskbar, Speaker Stage and HUD/tracker modules were not enabled or certified.
