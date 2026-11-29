const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path'), fs = require('fs');


ipcMain.handle('export', async (_, { folder, files }) => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'], title: 'Choose export location' });
  if (r.canceled) return { ok: false };
  const base = path.join(r.filePaths[0], folder);
  for (const f of files) {
    const p = path.join(base, f.path); fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, Buffer.from(f.data));
  }
  return { ok: true, dir: base };
});

app.whenReady().then(() => {
  const w = new BrowserWindow({ width: 1280, height: 860, minWidth: 980, backgroundColor: '#0b0a08', title: 'MK Magic Looper',
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  w.setMenuBarVisibility(false);
  w.loadFile(path.join(__dirname, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
