import assert from "node:assert/strict";
import { createServer } from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(rootDir, "src");
const distDir = path.join(rootDir, "dist");
const featuresDir = path.join(srcDir, "features");
const generatedFeaturePath = path.join(distDir, "src", "features.generated.js");

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function copyDirectory(source, destination) {
  await fs.mkdir(destination, { recursive: true });
  const entries = await fs.readdir(source, { withFileTypes: true });

  for (const entry of entries) {
    const sourcePath = path.join(source, entry.name);
    const destinationPath = path.join(destination, entry.name);

    if (entry.isDirectory()) {
      await copyDirectory(sourcePath, destinationPath);
    } else if (entry.isFile()) {
      await fs.copyFile(sourcePath, destinationPath);
    }
  }
}

async function discoverFeatures() {
  if (!(await pathExists(featuresDir))) {
    return [];
  }

  const entries = await fs.readdir(featuresDir, { withFileTypes: true });
  const featureNames = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }

    const indexPath = path.join(featuresDir, entry.name, "index.js");
    if (await pathExists(indexPath)) {
      featureNames.push(entry.name);
    }
  }

  return featureNames.sort((left, right) => left.localeCompare(right));
}

async function writeFeatureManifest() {
  const featureNames = await discoverFeatures();
  const imports = featureNames
    .map((featureName, index) => `import * as feature${index} from "./features/${featureName}/index.js";`)
    .join("\n");
  const exports = featureNames.map((_, index) => `feature${index}`).join(", ");
  const content = `${imports}${imports ? "\n\n" : ""}export const features = [${exports}];\nexport default features;\n`;

  await fs.mkdir(path.dirname(generatedFeaturePath), { recursive: true });
  await fs.writeFile(generatedFeaturePath, content, "utf8");
}

export async function build() {
  await fs.rm(distDir, { recursive: true, force: true });
  await copyDirectory(srcDir, path.join(distDir, "src"));
  await writeFeatureManifest();
}

function contentTypeFor(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
  }[extension] || "application/octet-stream";
}

function safeJoin(base, requestPath) {
  const decodedPath = decodeURIComponent(requestPath.split("?")[0]);
  const normalisedPath = path.normalize(decodedPath).replace(/^([.][.][/\\])+/, "");
  const filePath = path.join(base, normalisedPath === "/" ? "src/index.html" : normalisedPath);
  const relative = path.relative(base, filePath);

  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }

  return filePath;
}

export function createStaticServer(baseDir = distDir) {
  return createServer(async (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" });
      response.end();
      return;
    }

    const url = new URL(request.url || "/", "http://localhost");
    const filePath = safeJoin(baseDir, url.pathname);
    const candidatePath = filePath && (await pathExists(filePath)) ? filePath : path.join(baseDir, "src", "index.html");

    try {
      const body = await fs.readFile(candidatePath);
      response.writeHead(200, { "Content-Type": contentTypeFor(candidatePath) });
      if (request.method === "HEAD") {
        response.end();
      } else {
        response.end(body);
      }
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
    }
  });
}

async function start() {
  const port = Number.parseInt(process.env.PORT || "3000", 10);
  if (!(await pathExists(generatedFeaturePath))) {
    await build();
  }

  const server = createStaticServer();
  server.listen(port, () => {
    console.log(`Serving SPA on http://localhost:${port}`);
  });
}

async function check() {
  const files = [
    "package.json",
    "server.mjs",
    "src/index.html",
    "src/app/main.js",
    "src/app/registry.js",
    "src/app/store.js",
    "src/app/bus.js",
    "src/app/session.js",
    "src/app/theme.css",
  ];

  for (const relativePath of files) {
    const filePath = path.join(rootDir, relativePath);
    const contents = await fs.readFile(filePath, "utf8");
    assert.ok(contents.trim().length > 0, `${relativePath} should not be empty`);
  }
}

async function test() {
  await build();
  const manifest = await fs.readFile(generatedFeaturePath, "utf8");
  assert.equal(manifest, "export const features = [];\nexport default features;\n");

  const index = await fs.readFile(path.join(distDir, "src", "index.html"), "utf8");
  assert.match(index, /<main id="app"/);
  assert.match(index, /src="\/src\/app\/main\.js"/);

  const server = createStaticServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const rootResponse = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(rootResponse.status, 200);
    assert.match(await rootResponse.text(), /reLoom app shell/);

    const manifestResponse = await fetch(`http://127.0.0.1:${port}/src/features.generated.js`);
    assert.equal(manifestResponse.status, 200);
    assert.equal(await manifestResponse.text(), manifest);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

if (process.argv.includes("--build")) {
  await build();
} else if (process.argv.includes("--check")) {
  await check();
} else if (process.argv.includes("--test")) {
  await test();
} else if (import.meta.url === `file://${process.argv[1]}`) {
  await start();
}
