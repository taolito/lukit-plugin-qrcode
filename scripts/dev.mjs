#!/usr/bin/env node
/**
 * 零依赖本地开发脚本：自动同步当前插件至 ~/.lukit/plugins/<id> 并注册到 community-plugins.json
 * 运行后 Lukit 客户端会在 ~1.5 秒内自动热重载，无需重启或手动导入 .zip。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

const ROOT = process.cwd();
const ARGS = new Set(process.argv.slice(2));
const LUKIT_HOME = process.env.LUKIT_HOME || path.join(os.homedir(), ".lukit");
const PRESERVED = new Set(["data.json", "sync-data.json", "secrets.vault.json", "blobs"]);
const EXCLUDED = new Set([
  "node_modules", ".git", ".github", ".vscode", ".idea", "release", "dist",
  "scripts", "package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock",
  "README.md", ".gitignore", ".DS_Store", "Thumbs.db",
]);

function readManifest() {
  const raw = fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8");
  const m = JSON.parse(raw);
  if (!m.id || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(m.id)) {
    throw new Error(`无效的 manifest.json id: ${m.id}`);
  }
  return m;
}

function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, filePath);
}

function updateCommunityPlugins(id, enabled) {
  const file = path.join(LUKIT_HOME, "community-plugins.json");
  let list = [];
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (Array.isArray(parsed)) list = parsed.filter((x) => typeof x === "string");
    } catch {}
  }
  const has = list.includes(id);
  if (enabled && !has) {
    list.push(id);
    writeJsonAtomic(file, list);
    return true;
  }
  if (!enabled && has) {
    list = list.filter((x) => x !== id);
    writeJsonAtomic(file, list);
    return true;
  }
  return false;
}

function collectFiles(dir, rel = "") {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (EXCLUDED.has(ent.name) || PRESERVED.has(ent.name) || ent.name.endsWith(".zip")) continue;
    const nextRel = rel ? `${rel}/${ent.name}` : ent.name;
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...collectFiles(abs, nextRel));
    else if (ent.isFile()) out.push(nextRel);
  }
  return out;
}

function removeStaleFiles(targetDir, validSet, rel = "") {
  if (!fs.existsSync(targetDir)) return;
  for (const ent of fs.readdirSync(targetDir, { withFileTypes: true })) {
    if (!rel && PRESERVED.has(ent.name)) continue;
    const nextRel = rel ? `${rel}/${ent.name}` : ent.name;
    const abs = path.join(targetDir, ent.name);
    if (ent.isDirectory()) {
      removeStaleFiles(abs, validSet, nextRel);
      if (fs.readdirSync(abs).length === 0) fs.rmdirSync(abs);
    } else if (!validSet.has(nextRel)) {
      fs.unlinkSync(abs);
    }
  }
}

function syncOnce() {
  const manifest = readManifest();
  const targetDir = path.join(LUKIT_HOME, "plugins", manifest.id);
  fs.mkdirSync(targetDir, { recursive: true });
  const files = collectFiles(ROOT);
  const validSet = new Set(files);
  removeStaleFiles(targetDir, validSet);
  for (const rel of files) {
    if (rel === "manifest.json") continue;
    const dst = path.join(targetDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(ROOT, rel), dst);
  }
  if (validSet.has("manifest.json")) {
    fs.copyFileSync(path.join(ROOT, "manifest.json"), path.join(targetDir, "manifest.json"));
  }
  const newlyRegistered = updateCommunityPlugins(manifest.id, true);
  const now = new Date().toLocaleTimeString();
  console.log(`[${now}] ✅ 已同步 ${manifest.id} v${manifest.version || "0.1.0"} -> ${targetDir}${newlyRegistered ? "（已自动注册到 Lukit）" : ""}`);
}

if (ARGS.has("--unlink")) {
  const manifest = readManifest();
  updateCommunityPlugins(manifest.id, false);
  const targetDir = path.join(LUKIT_HOME, "plugins", manifest.id);
  if (fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  console.log(`✅ 已从本地 Lukit 取消注册并移除 ${manifest.id}`);
  process.exit(0);
}

syncOnce();
if (ARGS.has("--once")) process.exit(0);

console.log("👀 正在监听文件变更，保存后 Lukit 将自动热重载（按 Ctrl+C 退出）...");
let timer = null;
const scheduleSync = () => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      syncOnce();
    } catch (err) {
      console.error("同步失败:", err instanceof Error ? err.message : String(err));
    }
  }, 250);
};
fs.watch(ROOT, { recursive: process.platform === "win32" || process.platform === "darwin" }, (_evt, filename) => {
  if (!filename) return;
  const top = String(filename).split(/[\\/]/)[0];
  if (EXCLUDED.has(top) || PRESERVED.has(top)) return;
  scheduleSync();
});
