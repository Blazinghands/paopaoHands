import { build } from "esbuild";
import { access, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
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
const appCss = (await readFile(path.join(webDir, "styles.css"), "utf8")).replace(/<\/style/gi, "<\\/style");
const template = await readFile(path.join(webDir, "index.html"), "utf8");

async function collectSourceText(dir) {
  let text = "";
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) text += await collectSourceText(entryPath);
    else if (/\.(ts|css|html)$/.test(entry.name)) text += await readFile(entryPath, "utf8");
  }
  return text;
}

// MCP App 在宿主 iframe 中运行，不能依赖外部字体文件；把界面用到的 Noto Serif SC 分片内联进 HTML，
// 让离线/受限环境下也能和网页端一样使用同一套衬线字体。
async function buildFontCss() {
  const candidates = [
    path.resolve(packageRoot, "../../node_modules/@fontsource-variable/noto-serif-sc/index.css"),
    path.resolve(packageRoot, "node_modules/@fontsource-variable/noto-serif-sc/index.css")
  ];
  let cssPath = "";
  for (const candidate of candidates) {
    try {
      await access(candidate);
      cssPath = candidate;
      break;
    } catch {
      // try next location
    }
  }
  if (!cssPath) {
    console.warn("[paopao-hands-mcp] @fontsource-variable/noto-serif-sc not found; skipping embedded font");
    return "";
  }

  const sourceCss = await readFile(cssPath, "utf8");
  const fontDir = path.dirname(cssPath);
  const chars = [...new Set(await collectSourceText(webDir))].filter((ch) => ch.codePointAt(0) > 0x20);
  const blocks = sourceCss.match(/@font-face\s*\{[^}]*\}/g) || [];
  const embedded = [];
  let rawBytes = 0;

  for (const block of blocks) {
    const rangeMatch = block.match(/unicode-range:\s*([^;]+);/i);
    const urlMatch = block.match(/url\((["']?)([^)"']+)\1\)/i);
    if (!rangeMatch || !urlMatch) continue;
    const ranges = rangeMatch[1].split(",").map((part) => part.trim().replace(/^U\+/i, "").split("-"));
    const needed = chars.some((ch) => {
      const cp = ch.codePointAt(0);
      return ranges.some(([start, end]) => {
        const low = parseInt(start, 16);
        const high = end ? parseInt(end, 16) : low;
        return cp >= low && cp <= high;
      });
    });
    if (!needed) continue;
    let buffer;
    try {
      buffer = await readFile(path.resolve(fontDir, urlMatch[2]));
    } catch {
      continue;
    }
    rawBytes += buffer.length;
    const dataUri = "data:font/woff2;base64," + buffer.toString("base64");
    embedded.push(block.replace(/url\([^)]*\)/i, 'url("' + dataUri + '")'));
  }

  if (embedded.length > 0) {
    console.log(`[paopao-hands-mcp] embedded ${embedded.length} serif font slices (${(rawBytes / 1024).toFixed(0)} KB raw)`);
  }
  return embedded.join("\n");
}

const fontCss = await buildFontCss();
const css = (fontCss ? fontCss + "\n" : "") + appCss;

const html = template
  .replace("/*__APP_CSS__*/", () => css)
  .replace("/*__APP_JS__*/", () => js);

if (html.includes("/*__APP_CSS__*/") || html.includes("/*__APP_JS__*/")) {
  throw new Error("index.html template placeholders were not replaced");
}

const target = path.join(distDir, "paopao-app.html");
await writeFile(target, html, "utf8");
console.log(`[paopao-hands-mcp] built dist/paopao-app.html (${(Buffer.byteLength(html, "utf8") / 1024).toFixed(1)} KB)`);
