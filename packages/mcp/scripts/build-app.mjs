import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webDir = path.join(packageRoot, "web");
const distDir = path.join(packageRoot, "dist");

await mkdir(distDir, { recursive: true });

const result = await build({
  entryPoints: [path.join(webDir, "main.ts")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  minify: true,
  write: false,
  legalComments: "none",
  logLevel: "warning"
});

const output = result.outputFiles[0];
if (!output) throw new Error("esbuild did not produce output");

const js = output.text.replace(/<\/script/gi, "<\\/script");
const css = (await readFile(path.join(webDir, "styles.css"), "utf8")).replace(/<\/style/gi, "<\\/style");
const template = await readFile(path.join(webDir, "index.html"), "utf8");

const html = template
  .replace("/*__APP_CSS__*/", () => css)
  .replace("/*__APP_JS__*/", () => js);

if (html.includes("/*__APP_CSS__*/") || html.includes("/*__APP_JS__*/")) {
  throw new Error("index.html template placeholders were not replaced");
}

const target = path.join(distDir, "paopao-app.html");
await writeFile(target, html, "utf8");
console.log(`[paopao-hands-mcp] built dist/paopao-app.html (${(Buffer.byteLength(html, "utf8") / 1024).toFixed(1)} KB)`);
