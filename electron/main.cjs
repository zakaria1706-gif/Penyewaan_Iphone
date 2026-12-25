const { app, BrowserWindow, dialog, ipcMain } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')

const dataPath = () => path.join(app.getPath('userData'), 'kasirku-data.json')

async function readData() {
  try {
    return JSON.parse(await fs.readFile(dataPath(), 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Gagal membaca data kasir:', error)
    return null
  }
}

async function writeData(_event, data) {
  const file = dataPath()
  await fs.mkdir(path.dirname(file), { recursive: true })
  const temporaryFile = `${file}.tmp`
  await fs.writeFile(temporaryFile, JSON.stringify(data, null, 2), 'utf8')
  await fs.rename(temporaryFile, file)
  return true
}

async function exportCsv(_event, { filename, content }) {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: 'Ekspor data KasirKu',
    defaultPath: filename,
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  })
  if (canceled || !filePath) return false
  await fs.writeFile(filePath, `\ufeff${content}`, 'utf8')
  return true
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1050,
    minHeight: 700,
    title: 'KasirKu — Sistem Kasir',
    backgroundColor: '#f7f8fa',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (app.isPackaged) win.loadFile(path.join(__dirname, '../dist/index.html'))
  else win.loadURL('http://127.0.0.1:5173')
}

ipcMain.handle('data:load', readData)
ipcMain.handle('data:save', writeData)
ipcMain.handle('file:export-csv', exportCsv)

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
