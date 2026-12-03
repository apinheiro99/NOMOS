/* global process */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
const root = new URL("../prototype/", import.meta.url);
const port = Number(process.env.PROTOTYPE_PORT ?? 4173);
const host = process.env.PROTOTYPE_HOST ?? "127.0.0.1";
const types = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"text/javascript; charset=utf-8" };
createServer(async (req,res)=>{
  try {
    const raw = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
    const rel = normalize(raw === "/" ? "index.html" : raw.replace(/^\/+/, ""));
    if (rel.startsWith("..")) throw new Error("forbidden");
    const file = join(new URL(root).pathname, rel);
    if (!(await stat(file)).isFile()) throw new Error("not-file");
    res.writeHead(200,{"content-type":types[extname(file)] ?? "application/octet-stream","cache-control":"no-store"});
    res.end(await readFile(file));
  } catch { res.writeHead(404,{"content-type":"text/plain"}).end("Not found"); }
}).listen(port,host,()=>console.log(`NOMOS prototype listening on ${host}:${port}`));
