import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const read = (name) => readFile(new URL("../" + name, import.meta.url), "utf8");
const [html, style, raw, app] = await Promise.all(["src/page.html", "src/style.css", "src/core.mjs", "src/app.js"].map(read));
const core = raw.replace(/^export /gm, "");
const js = '"use strict";\n' + core + '\n' + app;
const hash = createHash("sha256").update(js).digest("base64");
await writeFile(new URL("../Spanledger.html", import.meta.url),
  html.replace("{{HASH}}", hash).replace("{{CSS}}", () => style).replace("{{JS}}", () => js));
