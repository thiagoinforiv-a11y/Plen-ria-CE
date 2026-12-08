// Exporta elementos de uma cena para o Thiago montar o vídeo com o rosto dele:
//   - um clipe por bloco, só partículas/mapa/foto (sem texto), em WebM com transparência e MP4 fundo preto (modo "Tela")
//   - um PNG transparente por bloco, com o texto, no momento em que tudo está montado
// Uso: node video/elementos.mjs cena-x.html pasta-saida nome1,nome2,...   (nomes dos blocos, na ordem)
import { createRequire } from "module";
import http from "http";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
const require = createRequire(import.meta.url);
let pw; try { pw = require("playwright"); } catch { pw = require("/opt/node-tools/node_modules/playwright"); }
const raiz = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const tipos = { ".html": "text/html", ".json": "application/json", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".js": "text/javascript", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => { const f = path.join(raiz, decodeURIComponent(q.url.split("?")[0])); if (!f.startsWith(raiz) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": tipos[path.extname(f).toLowerCase()] || "application/octet-stream" }); fs.createReadStream(f).pipe(r); });
await new Promise((ok) => srv.listen(0, ok));
const [cena, saida, nomesArg] = process.argv.slice(2), nomes = nomesArg.split(",");
const FPS = 30;
fs.mkdirSync(path.join(saida, "videos-sem-fundo"), { recursive: true }); fs.mkdirSync(path.join(saida, "videos-fundo-preto"), { recursive: true }); fs.mkdirSync(path.join(saida, "png-com-texto"), { recursive: true });
const b = await pw.chromium.launch();
const abrir = async (q) => { const p = await b.newPage({ viewport: { width: 540, height: 960 } }); await p.goto(`http://127.0.0.1:${srv.address().port}/video/${cena}?${q}`); await p.waitForFunction(() => window.pronto === true, null, { timeout: 60000 }); return p; };
const limpo = await abrir("limpo&alfa"), comTexto = await abrir("alfa");
const S = await limpo.evaluate(() => { const m = document.documentElement.innerHTML.match(/const S = (\[[^\]]+\])/); return JSON.parse(m[1]); });
const png = async (p, t) => Buffer.from((await p.evaluate((t) => { window.render(t); return document.getElementById("c").toDataURL("image/png"); }, t)).split(",")[1], "base64");
const ff = (args) => { const f = spawn("ffmpeg", ["-y", "-v", "error", ...args], { stdio: ["pipe", "inherit", "inherit"] }); return f; };
for (let i = 0; i < S.length - 1 && i < nomes.length; i++) {
  const nome = `${String(i + 1).padStart(2, "0")}-${nomes[i]}`, t0 = S[i], t1 = S[i + 1], n = Math.round((t1 - t0) * FPS);
  fs.writeFileSync(path.join(saida, "png-com-texto", nome + ".png"), await png(comTexto, t1 - 0.7));
  const ent = ["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "png", "-i", "-"];
  const mov = ff([...ent, "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "5M", "-auto-alt-ref", "0", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4", path.join(saida, "videos-sem-fundo", nome + ".webm")]);
  const mp4 = ff([...ent, "-filter_complex", "color=black:s=1080x1920:r=30[bg];[bg][0:v]overlay=shortest=1,format=yuv420p", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-movflags", "+faststart", path.join(saida, "videos-fundo-preto", nome + ".mp4")]);
  for (let k = 0; k < n; k++) { const buf = await png(limpo, t0 + k / FPS); for (const f of [mov, mp4]) if (!f.stdin.write(buf)) await new Promise((ok) => f.stdin.once("drain", ok)); }
  for (const f of [mov, mp4]) f.stdin.end(); await Promise.all([mov, mp4].map((f) => new Promise((ok) => f.on("close", ok))));
  console.log("✔", nome, `${(t1 - t0).toFixed(0)}s`);
}
await b.close(); srv.close();
