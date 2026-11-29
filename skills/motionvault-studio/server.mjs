import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  LOCAL_ROOT,
  LOCAL_VAULT,
  LOCAL_UPLOADS,
  LOCAL_DATA_FILE,
  EXT_ROOT,
  EXT_UPLOADS,
  EXT_DATA_FILE,
  isExternalConnected,
  syncLocalToExternal,
} from './sync_to_external.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3456;
const HOST = '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(LOCAL_UPLOADS, { recursive: true });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.m4v': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.ico': 'image/x-icon',
};

function readData() {
  if (!fs.existsSync(LOCAL_DATA_FILE)) {
    if (isExternalConnected() && fs.existsSync(EXT_DATA_FILE)) {
      fs.copyFileSync(EXT_DATA_FILE, LOCAL_DATA_FILE);
    } else {
      return { collections: [], items: [] };
    }
  }
  try {
    return JSON.parse(fs.readFileSync(LOCAL_DATA_FILE, 'utf-8'));
  } catch (err) {
    console.error('Failed to parse favorites.json:', err);
    return { collections: [], items: [] };
  }
}

function writeData(data) {
  const tmp = LOCAL_DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, LOCAL_DATA_FILE);
  if (isExternalConnected()) {
    try {
      fs.mkdirSync(path.dirname(EXT_DATA_FILE), { recursive: true });
      fs.copyFileSync(LOCAL_DATA_FILE, EXT_DATA_FILE);
    } catch {}
  }
}

function getStagedStats() {
  let files = 0;
  let bytes = 0;
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        files++;
        try { bytes += fs.statSync(full).size; } catch {}
      }
    }
  }
  walk(LOCAL_UPLOADS);
  // Also count loose files in ~/Documents/james_jani_剪辑 outside 动画收藏夹
  if (fs.existsSync(LOCAL_ROOT)) {
    for (const e of fs.readdirSync(LOCAL_ROOT, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === '动画收藏夹') continue;
      const full = path.join(LOCAL_ROOT, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        files++;
        try { bytes += fs.statSync(full).size; } catch {}
      }
    }
  }
  return { files, mb: Math.round((bytes / (1024 * 1024)) * 10) / 10 };
}

function resolveMediaPath(rawPath) {
  if (!rawPath) return null;
  if (fs.existsSync(rawPath)) return rawPath;
  // Fallback between external and local uploads
  if (rawPath.startsWith(EXT_UPLOADS + path.sep)) {
    const alt = path.join(LOCAL_UPLOADS, path.relative(EXT_UPLOADS, rawPath));
    if (fs.existsSync(alt)) return alt;
  } else if (rawPath.startsWith(LOCAL_UPLOADS + path.sep)) {
    const alt = path.join(EXT_UPLOADS, path.relative(LOCAL_UPLOADS, rawPath));
    if (fs.existsSync(alt)) return alt;
  }
  return null;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf-8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveFileWithRange(req, res, filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('File not found (external drive may be disconnected)');
    return;
  }

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.writeHead(404);
    res.end('File not accessible');
    return;
  }

  if (!stat.isFile()) {
    res.writeHead(400);
    res.end('Not a file');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 8 * 1024 * 1024 - 1, fileSize - 1);

    if (Number.isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` });
      res.end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
    });
    const stream = fs.createReadStream(filePath, { start, end });
    stream.on('error', () => res.end());
    stream.pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-cache',
    });
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => res.end());
    stream.pipe(res);
  }
}

function scanDirectoryForMedia(dirPath, existingPaths, collectionName) {
  const results = [];
  const videoExts = new Set(['.mp4', '.mov', '.webm', '.m4v']);
  const imageExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
  const audioExts = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac']);

  function walk(current, depth = 0) {
    if (depth > 4) return;
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === '动画收藏夹') continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!videoExts.has(ext) && !imageExts.has(ext) && !audioExts.has(ext)) continue;
        if (existingPaths.has(full)) continue;
        let sizeMB = 0;
        try {
          sizeMB = Math.round((fs.statSync(full).size / (1024 * 1024)) * 10) / 10;
        } catch {}
        const type = videoExts.has(ext) ? 'video' : (audioExts.has(ext) ? 'sfx' : 'image');
        const usage = type === 'video' ? '运镜与动态排版' : (type === 'sfx' ? '音效素材 (SFX)' : '背景与质感素材');
        const title = path.basename(entry.name, ext).replace(/_/g, ' ');
        results.push({
          id: 'item_' + crypto.randomBytes(6).toString('hex'),
          type,
          title,
          description: `从本地目录扫描导入 (${sizeMB} MB)`,
          collection: collectionName || '本地导入',
          usage,
          tags: [type === 'video' ? '本地视频' : (type === 'sfx' ? '音效' : '背景图'), ext.slice(1).toUpperCase()],
          localPath: full,
          fileSizeMB: sizeMB,
          starred: false,
          createdAt: new Date().toISOString(),
        });
      }
    }
  }

  walk(dirPath);
  return results;
}

// Auto-watch external drive connection every 8 seconds -> auto-sync immediately on mount!
let prevExternalState = isExternalConnected();
if (prevExternalState) {
  syncLocalToExternal({ notify: false });
}
setInterval(() => {
  const nowConnected = isExternalConnected();
  if (nowConnected && !prevExternalState) {
    console.log('💾 检测到外置硬盘已插入，正在自动同步本地暂存素材到外置硬盘...');
    syncLocalToExternal({ notify: true });
  }
  prevExternalState = nowConnected;
}, 8000);

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(reqUrl.pathname);

  try {
    // API: Storage status
    if (pathname === '/api/storage' && req.method === 'GET') {
      const staged = getStagedStats();
      return sendJson(res, 200, {
        externalConnected: isExternalConnected(),
        localStagedFiles: staged.files,
        localStagedMB: staged.mb,
        localRoot: LOCAL_ROOT,
        extRoot: EXT_ROOT,
      });
    }

    // API: Manual trigger sync local -> external
    if (pathname === '/api/sync' && req.method === 'POST') {
      const result = syncLocalToExternal({ notify: false });
      return sendJson(res, 200, result);
    }

    // API: Get all data
    if (pathname === '/api/data' && req.method === 'GET') {
      return sendJson(res, 200, readData());
    }

    // API: Create item
    if (pathname === '/api/items' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const data = readData();
      const item = {
        id: 'item_' + crypto.randomBytes(6).toString('hex'),
        type: body.type || 'video',
        title: (body.title || '未命名动画').trim(),
        description: body.description || '',
        collection: (body.collection || '默认合集').trim(),
        usage: (body.usage || '').trim(),
        style: (body.style || '').trim(),
        tags: Array.isArray(body.tags) ? body.tags.filter(Boolean) : [],
        localPath: body.localPath || '',
        mediaUrl: body.mediaUrl || '',
        thumbUrl: body.thumbUrl || '',
        sourceUrl: body.sourceUrl || '',
        code: body.code || '',
        duration: body.duration || '',
        fileSizeMB: body.fileSizeMB || null,
        starred: Boolean(body.starred),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      data.items.unshift(item);
      if (item.collection && !data.collections.includes(item.collection)) {
        data.collections.push(item.collection);
      }
      writeData(data);
      return sendJson(res, 201, item);
    }

    // API: Update item
    if (pathname.startsWith('/api/items/') && req.method === 'PUT') {
      const id = pathname.slice('/api/items/'.length);
      const body = await readJsonBody(req);
      const data = readData();
      const idx = data.items.findIndex((i) => i.id === id);
      if (idx === -1) return sendJson(res, 404, { error: 'Not found' });
      const updated = {
        ...data.items[idx],
        ...body,
        id,
        updatedAt: new Date().toISOString(),
      };
      data.items[idx] = updated;
      if (updated.collection && !data.collections.includes(updated.collection)) {
        data.collections.push(updated.collection);
      }
      writeData(data);
      return sendJson(res, 200, updated);
    }

    // API: Delete item
    if (pathname.startsWith('/api/items/') && req.method === 'DELETE') {
      const id = pathname.slice('/api/items/'.length);
      const data = readData();
      const idx = data.items.findIndex((i) => i.id === id);
      if (idx === -1) return sendJson(res, 404, { error: 'Not found' });
      const [removed] = data.items.splice(idx, 1);
      writeData(data);
      return sendJson(res, 200, { deleted: true, id: removed.id });
    }

    // API: Upload binary file -> directly to external drive if plugged in, else stage locally!
    if (pathname === '/api/upload' && req.method === 'POST') {
      const rawName = decodeURIComponent(req.headers['x-filename'] || 'upload.bin');
      const safeExt = path.extname(rawName).toLowerCase() || '.bin';
      const baseName = path
        .basename(rawName, safeExt)
        .replace(/[^\w\u4e00-\u9fa5\-]/g, '_')
        .slice(0, 48);
      const finalName = `${Date.now()}_${baseName}${safeExt}`;

      const useExt = isExternalConnected();
      const targetDir = useExt ? EXT_UPLOADS : LOCAL_UPLOADS;
      fs.mkdirSync(targetDir, { recursive: true });
      const destPath = path.join(targetDir, finalName);

      const ws = fs.createWriteStream(destPath);
      let bytes = 0;
      req.on('data', (chunk) => { bytes += chunk.length; });
      req.pipe(ws);
      ws.on('finish', () => {
        sendJson(res, 201, {
          filename: finalName,
          mediaUrl: `/uploads/${encodeURIComponent(finalName)}`,
          localPath: destPath,
          savedTo: useExt ? 'external' : 'local_staged',
          sizeMB: Math.round((bytes / (1024 * 1024)) * 10) / 10,
        });
      });
      ws.on('error', (err) => {
        sendJson(res, 500, { error: err.message });
      });
      return;
    }

    // API: Scan local directory
    if (pathname === '/api/scan' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const dirPath = (body.dirPath || '').trim();
      if (!dirPath || !fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
        return sendJson(res, 400, { error: '目录不存在或无法访问' });
      }
      const data = readData();
      const existingPaths = new Set(data.items.map((i) => i.localPath).filter(Boolean));
      const newItems = scanDirectoryForMedia(dirPath, existingPaths, body.collection || path.basename(dirPath));
      if (newItems.length > 0) {
        data.items.unshift(...newItems);
        const col = newItems[0].collection;
        if (col && !data.collections.includes(col)) data.collections.push(col);
        writeData(data);
      }
      return sendJson(res, 200, { imported: newItems.length, items: newItems });
    }

    // API: Reveal in Finder (macOS)
    if (pathname === '/api/reveal' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const resolved = resolveMediaPath(body.localPath);
      if (!resolved) {
        return sendJson(res, 404, { error: '文件不存在（若在外置硬盘上，请先插上外置硬盘）' });
      }
      execFile('open', ['-R', resolved], (err) => {
        if (err) return sendJson(res, 500, { error: err.message });
        sendJson(res, 200, { ok: true });
      });
      return;
    }

    // API: Export JSON
    if (pathname === '/api/export' && req.method === 'GET') {
      const data = readData();
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="motionvault-backup.json"',
      });
      res.end(JSON.stringify(data, null, 2));
      return;
    }

    // API: Import JSON (merge)
    if (pathname === '/api/import' && req.method === 'POST') {
      const body = await readJsonBody(req, 20 * 1024 * 1024);
      if (!Array.isArray(body.items)) {
        return sendJson(res, 400, { error: '无效的备份文件格式' });
      }
      const data = readData();
      const existingIds = new Set(data.items.map((i) => i.id));
      let added = 0;
      for (const item of body.items) {
        if (!item.id || !existingIds.has(item.id)) {
          data.items.push({ ...item, id: item.id || 'item_' + crypto.randomBytes(6).toString('hex') });
          added++;
        }
      }
      if (Array.isArray(body.collections)) {
        for (const c of body.collections) {
          if (c && !data.collections.includes(c)) data.collections.push(c);
        }
      }
      writeData(data);
      return sendJson(res, 200, { added, total: data.items.length });
    }

    // Media streaming by absolute path (with dual-drive fallback)
    if (pathname === '/api/media' && req.method === 'GET') {
      const rawPath = reqUrl.searchParams.get('path');
      const resolved = resolveMediaPath(rawPath);
      return serveFileWithRange(req, res, resolved);
    }

    // Uploaded files (check external first, then local staging)
    if (pathname.startsWith('/uploads/') && req.method === 'GET') {
      const fileName = path.basename(pathname);
      const extCandidate = path.join(EXT_UPLOADS, fileName);
      const localCandidate = path.join(LOCAL_UPLOADS, fileName);
      const target = (isExternalConnected() && fs.existsSync(extCandidate)) ? extCandidate : localCandidate;
      return serveFileWithRange(req, res, target);
    }

    // Static frontend files
    let staticPath = pathname === '/' ? '/index.html' : pathname;
    const resolved = path.resolve(PUBLIC_DIR, '.' + staticPath);
    if (!resolved.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    return serveFileWithRange(req, res, resolved);
  } catch (err) {
    console.error('Server error:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err.message || 'Internal Server Error' });
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`\n🎬 动画收藏夹 (MotionVault 本地常驻双盘版) 已启动!`);
  console.log(`👉 浏览器访问: http://${HOST}:${PORT}`);
  console.log(`💻 本地工作区: ${LOCAL_ROOT}`);
  console.log(`💾 外置硬盘:   ${isExternalConnected() ? '已连接 (' + EXT_ROOT + ')' : '未连接（离线暂存模式，插盘后自动迁移）'}\n`);
});
