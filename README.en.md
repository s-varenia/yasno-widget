# YASNO outage widget for Scriptable

[Українська](README.md)

This iPhone and iPad widget shows scheduled power outages in Kyiv using data from YASNO. The schedule can differ from actual power availability. Tapping the widget opens the [YASNO outage schedule](https://static.yasno.ua/kyiv/outages).

## Install with automatic updates

1. Install [Scriptable](https://apps.apple.com/app/id1405459188).
2. Download [yasno-widget-loader.js](https://github.com/s-varenia/yasno-widget/releases/latest/download/yasno-widget-loader.js). Move the file to **Files → iCloud Drive → Scriptable**, or create a script in Scriptable and paste the entire file into it.
3. Run the loader in Scriptable. Enter the street and building number in separate fields. Optionally enter a name such as “Home”. Tap **Зберегти адресу** (Save address). The widget uses the YASNO API to find your outage group and saves your settings on the device.
4. Add a Scriptable widget to the Home Screen. Under **Edit Widget**, select your script in the **Script** field and leave **Parameter** blank.

The loader checks the [latest stable release](https://github.com/s-varenia/yasno-widget/releases/latest) when you run it manually. It downloads the compact `yasno-widget.min.js` and can use the readable file from an older release. On the Home Screen, it checks on first run and again when iOS runs the script at least 15 minutes after the last successful check. If a download or update fails, the loader tries the last working copy from this source.

**Migrating from Gist.** Replace the contents of the old loader in Scriptable once and run it while online. Keep the script name so your existing widgets continue to use it. Your saved address and widget parameters carry over.

**Manual installation.** You can install [yasno-widget.js](https://github.com/s-varenia/yasno-widget/releases/latest/download/yasno-widget.js) as a standalone script and replace it with the file from a new release when you want to update.

## Add another address

Run the script again in Scriptable to change the default address. To display several addresses, add separate widgets that use the same script and give each its own **Parameter**.

- By address, enter `Хрещатик|22|Home`. The name is optional.
- By outage group, enter `20.1|Home` or `20.1` if you already know the group number. This option supports Kyiv.

If the **Parameter** keyboard does not accept Cyrillic, type the value in Notes and paste it. If YASNO changes your outage group, update any group number you entered manually.

## Read the widget

- Red marks scheduled outages, green marks periods with no scheduled outage, and gray marks missing or unknown data. Times are shown in Kyiv time.
- On iPad, **Extra Large** shows the total outage time for the day and the duration of each displayed outage. Medium shows the version beside the update time. Large and Extra Large show it at the bottom.
- **Medium** shows today's and tomorrow's outages on separate lines when tomorrow's schedule is available. `+N` counts additional intervals for that day.
- The widget caches schedules for 10 minutes. On supported Scriptable versions, the ↻ button requests the schedule from YASNO immediately. It shows ✓ or ! after the request. iOS may delay the redraw or changes to the system countdown label.

## Develop and release

| Path | Contents |
| --- | --- |
| [src/yasno-widget.js](src/yasno-widget.js) | Widget source |
| [src/yasno-widget-loader.js](src/yasno-widget-loader.js) | Scriptable loader |
| [preview/index.html](preview/index.html) | Local preview with sample data. Open the file in a browser |
| [tests/widget.test.mjs](tests/widget.test.mjs) | Tests with mocked Scriptable, YASNO, and GitHub |
| [scripts/build.mjs](scripts/build.mjs) | Packages the readable script, minified script, and loader into `dist/` |
| [.github/workflows/widget.yml](.github/workflows/widget.yml) | Checks and release publishing |

Use Node.js 24 for local builds. `npm ci` installs esbuild for minification.

```sh
npm ci
node scripts/build.mjs
node tests/widget.test.mjs --dist
```

To release an update, change `WIDGET_VERSION` in `src/yasno-widget.js` and the version shown in the preview. After pushing `main`, push the tag for the widget version, for example `v1.0.8`.

```sh
git tag v1.0.8
git push origin v1.0.8
```

GitHub Actions runs checks on `main` and on pull requests. When you push a tag, it runs the tests again, checks that the tag matches `WIDGET_VERSION`, and publishes all three `.js` files to GitHub Releases. The readable `yasno-widget.js` has a settings section for manual installations.
