import { readdir, readFile } from "node:fs/promises";
import { dirname, join, normalize, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"]);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const srcRoot = join(root, "src");
const verticalRoot = join(srcRoot, "verticals", "barber") + sep;
const verticalRegistryFile = join(srcRoot, "verticals", "registry.ts");
const blockedWords = ["barber", "barbero", "barberia", "barbería"];

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return sourceExtensions.has(entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase())
        ? [path]
        : [];
    }),
  );
  return nested.flat();
}

export function findLexicalViolations(files) {
  const pattern = new RegExp(blockedWords.join("|"), "i");
  return files
    .filter(({ path, content }) => {
      const resolvedPath = resolve(path);
      if (resolvedPath.startsWith(verticalRoot)) return false;
      const checkedContent =
        resolvedPath === verticalRegistryFile
          ? content.replace(/(['"])\.\/barber(?:\/index)?\1/g, "$1./registered-vertical$1")
          : content;
      return pattern.test(checkedContent);
    })
    .map(({ path }) => `Forbidden vertical wording in ${path}`);
}

function coreImportTargets(content) {
  const targets = [];
  const staticImport = /\b(?:import|export)\s+(?:type\s+)?(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g;
  const dynamicImport = /\b(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/g;
  for (const pattern of [staticImport, dynamicImport]) {
    for (const match of content.matchAll(pattern)) targets.push(match[1]);
  }
  return targets;
}

function isBlockedCoreTarget(target, filePath) {
  if (/^(?:next|@supabase|react)(?:\/|$)/.test(target)) return true;
  if (/^(?:@\/|src\/)?(?:adapters|app)(?:\/|$)/.test(target)) return true;
  if (target.startsWith(".")) {
    const pathFromSrc = normalize(relative(srcRoot, resolve(dirname(filePath), target)));
    return /^(?:adapters|app)(?:\/|$)/.test(pathFromSrc);
  }
  return false;
}

export function findCoreImportViolations(files) {
  return files.flatMap(({ path, content }) => {
    const absolutePath = resolve(path);
    if (!absolutePath.startsWith(join(srcRoot, "core") + sep)) return [];
    return coreImportTargets(content)
      .filter((target) => isBlockedCoreTarget(target, absolutePath))
      .map((target) => `Forbidden core import "${target}" in ${path}`);
  });
}

export async function verifyArchitecture() {
  const paths = await sourceFiles(srcRoot);
  const files = await Promise.all(paths.map(async (path) => ({ path, content: await readFile(path, "utf8") })));
  return [...findLexicalViolations(files), ...findCoreImportViolations(files)];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const violations = await verifyArchitecture();
  if (violations.length > 0) {
    console.error(violations.join("\n"));
    process.exitCode = 1;
  } else {
    console.log("Architecture and vertical wording checks passed.");
  }
}
