import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { transformSync } from "esbuild";

const source = new URL("../src/", import.meta.url);
const output = new URL("../dist/", import.meta.url);
const widget = readFileSync(new URL("yasno-widget.js", source), "utf8");
const marker = "// yasno-widget: scriptable";
const firstLine = widget.split(/\r?\n/, 1)[0];
const version = /^const WIDGET_VERSION = "(\d+\.\d+\.\d+)";$/m.exec(widget)?.[1];
if (!version || firstLine !== marker) {
  throw new Error("Widget version or Scriptable marker is missing");
}

const tag = process.argv[2];
if (tag && tag !== `v${version}`) {
  throw new Error(`Release tag ${tag} does not match widget version v${version}`);
}

const minified = transformSync(widget, {
  charset: "utf8",
  minify: true,
  target: "es2022",
  banner: marker,
  sourcefile: "yasno-widget.js",
});
mkdirSync(output, { recursive: true });
for (const file of ["yasno-widget.js", "yasno-widget-loader.js"]) {
  copyFileSync(new URL(file, source), new URL(file, output));
}
writeFileSync(new URL("yasno-widget.min.js", output), minified.code);
console.log(`Packaged Scriptable files for v${version}`);
