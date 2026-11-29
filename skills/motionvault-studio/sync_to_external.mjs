import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

export const LOCAL_ROOT = '~/gemini本地剪辑';
export const LOCAL_VAULT = path.join(LOCAL_ROOT, '动画收藏夹');
export const LOCAL_UPLOADS = path.join(LOCAL_VAULT, 'uploads');
export const LOCAL_DATA_FILE = path.join(LOCAL_VAULT, 'data', 'favorites.json');
export const SYNC_LOG_FILE = path.join(LOCAL_VAULT, 'data', 'sync.log');

export const EXT_DRIVE_ROOT = '/Volumes/外接硬盘';
export const EXT_ROOT = path.join(EXT_DRIVE_ROOT, 'gemini. 剪辑');
export const EXT_VAULT = path.join(EXT_ROOT, '动画收藏夹');
export const EXT_UPLOADS = path.join(EXT_VAULT, 'uploads');
export const EXT_DATA_FILE = path.join(EXT_VAULT, 'data', 'favorites.json');

export function isExternalConnected() {
  try {
    return fs.existsSync(EXT_DRIVE_ROOT) && fs.existsSync(EXT_ROOT) && fs.statSync(EXT_ROOT).isDirectory();
  } catch {
    return false;
  }
}

function logLine(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  try {
    fs.mkdirSync(path.dirname(SYNC_LOG_FILE), { recursive: true });
    fs.appendFileSync(SYNC_LOG_FILE, line, 'utf-8');
  } catch {}
  return line;
}

function moveFileVerified(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const srcStat = fs.statSync(src);
  fs.copyFileSync(src, dest);
  const destStat = fs.statSync(dest);
  if (destStat.size !== srcStat.size) {
    throw new Error(`Size mismatch copying ${src}`);
  }
  fs.unlinkSync(src);
  return srcStat.size;
}

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function removeEmptyDirs(dir, keepRoot = true) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) removeEmptyDirs(full, false);
  }
  if (!keepRoot) {
    const remaining = fs.readdirSync(dir).filter((n) => !n.startsWith('.'));
    if (remaining.length === 0) {
      try { fs.rmdirSync(dir); } catch {}
    }
  }
}

export function syncLocalToExternal({ notify = false } = {}) {
  if (!isExternalConnected()) {
    return { externalConnected: false, syncedFiles: 0, freedMB: 0, message: '外置硬盘未连接，暂存本地模式' };
  }

  fs.mkdirSync(EXT_UPLOADS, { recursive: true });
  fs.mkdirSync(path.dirname(EXT_DATA_FILE), { recursive: true });

  let syncedFiles = 0;
  let freedBytes = 0;
  const movedMap = new Map();

  // 1. Sync files in local uploads/ -> external uploads/:
  //    - Files <= 50 MB (animation clips, SFX, BGM, backgrounds) are MIRRORED (kept locally so offline playback always works!)
  //    - Files > 50 MB (large 4K videos) are MOVED to external drive to save local SSD space.
  const KEEP_LOCAL_MAX_BYTES = 50 * 1024 * 1024;
  for (const src of walkFiles(LOCAL_UPLOADS)) {
    const rel = path.relative(LOCAL_UPLOADS, src);
    const dest = path.join(EXT_UPLOADS, rel);
    try {
      const srcStat = fs.statSync(src);
      if (srcStat.size <= KEEP_LOCAL_MAX_BYTES) {
        if (!fs.existsSync(dest) || fs.statSync(dest).size !== srcStat.size) {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(src, dest);
          syncedFiles++;
        }
      } else {
        const sz = moveFileVerified(src, dest);
        movedMap.set(src, dest);
        syncedFiles++;
        freedBytes += sz;
      }
    } catch (err) {
      logLine(`ERROR syncing upload ${src}: ${err.message}`);
    }
  }

  // 2. Move any loose project files/folders placed directly in ~/Documents/james_jani_剪辑/ (excluding 动画收藏夹) -> /Volumes/外接硬盘/gemini. 剪辑/
  if (fs.existsSync(LOCAL_ROOT)) {
    for (const entry of fs.readdirSync(LOCAL_ROOT, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === '动画收藏夹') continue;
      const srcPath = path.join(LOCAL_ROOT, entry.name);
      if (entry.isFile()) {
        const destPath = path.join(EXT_ROOT, entry.name);
        try {
          const sz = moveFileVerified(srcPath, destPath);
          movedMap.set(srcPath, destPath);
          syncedFiles++;
          freedBytes += sz;
        } catch (err) {
          logLine(`ERROR moving file ${srcPath}: ${err.message}`);
        }
      } else if (entry.isDirectory()) {
        for (const f of walkFiles(srcPath)) {
          const rel = path.relative(LOCAL_ROOT, f);
          const dest = path.join(EXT_ROOT, rel);
          try {
            const sz = moveFileVerified(f, dest);
            movedMap.set(f, dest);
            syncedFiles++;
            freedBytes += sz;
          } catch (err) {
            logLine(`ERROR moving dir file ${f}: ${err.message}`);
          }
        }
        removeEmptyDirs(srcPath, false);
      }
    }
  }

  // 3. Update localPath references in favorites.json and mirror favorites.json to external drive
  if (fs.existsSync(LOCAL_DATA_FILE)) {
    try {
      const data = JSON.parse(fs.readFileSync(LOCAL_DATA_FILE, 'utf-8'));
      let jsonChanged = false;
      for (const item of data.items || []) {
        if (item.localPath && movedMap.has(item.localPath)) {
          item.localPath = movedMap.get(item.localPath);
          jsonChanged = true;
        } else if (item.localPath && item.localPath.startsWith(LOCAL_UPLOADS + path.sep)) {
          const candidate = path.join(EXT_UPLOADS, path.relative(LOCAL_UPLOADS, item.localPath));
          if (fs.existsSync(candidate)) {
            item.localPath = candidate;
            jsonChanged = true;
          }
        }
      }
      if (jsonChanged) {
        const tmp = LOCAL_DATA_FILE + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
        fs.renameSync(tmp, LOCAL_DATA_FILE);
      }
      // Mirror favorites.json to external drive as backup
      fs.copyFileSync(LOCAL_DATA_FILE, EXT_DATA_FILE);
    } catch (err) {
      logLine(`ERROR syncing favorites.json: ${err.message}`);
    }
  }

  const freedMB = Math.round((freedBytes / (1024 * 1024)) * 10) / 10;
  if (syncedFiles > 0) {
    logLine(`SYNCED ${syncedFiles} files to external drive, freed ${freedMB} MB local SSD.`);
    if (notify) {
      execFile('osascript', [
        '-e',
        `display notification "已自动迁移 ${syncedFiles} 个素材到外置硬盘，释放本地 ${freedMB} MB 空间" with title "动画收藏夹 · 自动同步完成"`,
      ], () => {});
    }
  }

  return {
    externalConnected: true,
    syncedFiles,
    freedMB,
    message: syncedFiles > 0
      ? `已自动迁移 ${syncedFiles} 个文件到外置硬盘（释放 ${freedMB} MB 本地空间）`
      : '外置硬盘已连接，本地与外置硬盘已保持最新同步',
  };
}

// If invoked directly by CLI or macOS LaunchAgent
if (import.meta.url === `file://${process.argv[1]}`) {
  const res = syncLocalToExternal({ notify: true });
  console.log(JSON.stringify(res));
}
