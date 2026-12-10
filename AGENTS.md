# YASNO widget agent guide

## Visual changes

- Use `preview/yasno-widgets.figcraft` for widget design reviews. Open the current document and preserve any edits already made by the user.
- Edit the main iPad widget components on the iPad mini page. The `README Preview` page uses linked instances. Export `README Overview` as a transparent 2× PNG to `preview/readme-preview.png` when the README preview needs an update.
- Make proposed visual changes in FigCraft and show the affected frames for review. Wait for the user's approval before applying those changes to `src/yasno-widget.js`. Treat approval of a specific FigCraft revision as approval to implement that revision.
- Use Apple’s [widget specifications](https://developer.apple.com/design/human-interface-guidelines/widgets#Specifications) and the current Scriptable layout as references. Separate iPadOS canvas dimensions from the smaller Home Screen display dimensions. Use SF Pro when available and disclose any substitute used for design review. Keep the runtime on Scriptable’s system font API.
- Check the affected widget sizes in light and dark appearances. Use sample data, especially for public previews. For layout changes, check long Ukrainian strings and crowded schedules. Use real Scriptable screenshots to confirm native layout and clipping when available.
- Use the local FigCraft MCP or CLI for editing and exporting the design.

## Scriptable development

- Edit the widget in `src/yasno-widget.js` and the release loader in `src/yasno-widget-loader.js`. Generate release files with `node scripts/build.mjs`.
- Run `npm ci` when dependencies are missing. Verify the source and the minified build with `node tests/widget.test.mjs` and `node tests/widget.test.mjs --dist` after building.
- Match the version in `WIDGET_VERSION` to the Git tag for release builds. GitHub Actions publishes a release when the version tag is pushed. Publish or push tags only when the user asks.
- Keep the Ukrainian and English READMEs aligned when a change affects documented behavior.
