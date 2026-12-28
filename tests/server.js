/*
 * A tiny web server for trying the app on this computer. No packages needed.
 *
 *     node tests/server.js          then open http://localhost:8000
 *     node tests/server.js 9000     to use another port
 *
 * The browser tests (tests/e2e.js) start this server by themselves.
 */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

// GitHub Pages serves the site from a sub-folder of its address (/mental-math/).
// The same files are served under that address here too, so the tests can check
// that nothing in the app depends on being at the top of a site.
const SUB = "/mental-math";

function start(port) {
  const server = http.createServer((req, res) => {
    let rel = decodeURIComponent(req.url.split("?")[0]);
    if (rel === SUB) {
      res.writeHead(301, { Location: SUB + "/" });
      res.end();
      return;
    }
    if (rel.startsWith(SUB + "/")) rel = rel.slice(SUB.length);
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.join(ROOT, path.normalize(rel));
    // Only serve files inside the project folder.
    if (file !== ROOT && !file.startsWith(ROOT + path.sep)) {
      res.writeHead(403);
      res.end("Not allowed");
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not found");
        return;
      }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

module.exports = { start };

if (require.main === module) {
  const port = Number(process.argv[2]) || 8000;
  start(port).then(() => console.log(`Mental math practice is running at http://localhost:${port}  (Ctrl+C to stop)`));
}
