# Chat CSS sources

Run `node tools/build-styles.mjs` after edits; `--check` rejects stale outputs.
The four generated stylesheets stay standalone at their existing public URLs.
Includes expand in place, preserving selector specificity and rule order.

- `shared/`: portrait geometry, token framing, ruby and merge rules shared by live/export.
- `compatibility/`: overrides of Foundry's outer message shell and v13 notification layout.
- `templates/`: live/export differences, including D&D native-header integration.

`!important` is retained where an integration/state rule must override core/system styles.
This generation change does not weaken compatibility rules based on counts alone.
Export files intentionally contain the shared rules: saved HTML has no dependency on a live stylesheet.
