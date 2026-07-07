import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let db;

function createWindow() {
  const win = new BrowserWindow({
    width: 1400, height: 900,
    // ESM preload (.mjs) 需 sandbox:false（Electron 對 sandboxed renderer 只支援 CJS preload）
    webPreferences: { preload: path.join(__dirname, '../preload/preload.mjs'), sandbox: false },
  });
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

// 統一註冊：channel 'repo:method' → db[repo][method](...args)
function registerRepo(repo, methods) {
  for (const m of methods) {
    ipcMain.handle(`${repo}:${m}`, (_e, ...args) => db[repo][m](...args));
  }
}

app.whenReady().then(async () => {
  db = await openDb({ filePath: path.join(app.getPath('userData'), 'daotan5.db') });
  registerRepo('persons',   ['list', 'get', 'create', 'update', 'remove']);
  registerRepo('families',  ['list', 'create', 'update', 'remove']);
  registerRepo('templates', ['list', 'get', 'create', 'update', 'remove']);
  registerRepo('fonts',     ['list', 'get', 'create', 'remove']);
  registerRepo('printers',  ['list', 'get', 'upsert']);

  ipcMain.handle('app:backupTo', async () => {
    const { filePath } = await dialog.showSaveDialog({ defaultPath: 'daotan5-backup.db' });
    if (filePath) db.backupTo(filePath);
    return filePath ?? null;
  });

  ipcMain.handle('app:exportPdf', async (_e, bytes, suggestedName) => {
    const { filePath } = await dialog.showSaveDialog({ defaultPath: suggestedName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (filePath) fs.writeFileSync(filePath, Buffer.from(bytes));
    return filePath ?? null;
  });

  createWindow();
});
app.on('window-all-closed', () => app.quit());
