const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('rentalApi', {
  getAuthState: () => ipcRenderer.invoke('auth:state'),
  setupAdmin: (credentials) => ipcRenderer.invoke('auth:setup-admin', credentials),
  resetAdminPassword: (credentials) => ipcRenderer.invoke('auth:reset-admin-password', credentials),
  login: (credentials) => ipcRenderer.invoke('auth:login', credentials),
  logout: (token) => ipcRenderer.invoke('auth:logout', token),
  getData: (token) => ipcRenderer.invoke('app:data', token),
  saveDevice: (payload) => ipcRenderer.invoke('device:save', payload),
  archiveDevice: (payload) => ipcRenderer.invoke('device:archive', payload),
  saveCustomer: (payload) => ipcRenderer.invoke('customer:save', payload),
  createRentalCustomer: (payload) => ipcRenderer.invoke('customer:create-for-rental', payload),
  archiveCustomer: (payload) => ipcRenderer.invoke('customer:archive', payload),
  createRental: (payload) => ipcRenderer.invoke('rental:create', payload),
  deleteRental: (payload) => ipcRenderer.invoke('rental:delete', payload),
  updateRental: (payload) => ipcRenderer.invoke('rental:update', payload),
  extendRental: (payload) => ipcRenderer.invoke('rental:extend', payload),
  addPayment: (payload) => ipcRenderer.invoke('rental:payment', payload),
  processReturn: (payload) => ipcRenderer.invoke('rental:return', payload),
  createReservation: (payload) => ipcRenderer.invoke('reservation:create', payload),
  cancelReservation: (payload) => ipcRenderer.invoke('reservation:cancel', payload),
  deleteReservation: (payload) => ipcRenderer.invoke('reservation:delete', payload),
  createMaintenance: (payload) => ipcRenderer.invoke('maintenance:create', payload),
  completeMaintenance: (payload) => ipcRenderer.invoke('maintenance:complete', payload),
  createUser: (payload) => ipcRenderer.invoke('user:create', payload),
  setUserActive: (payload) => ipcRenderer.invoke('user:active', payload),
  chooseAttachment: (payload) => ipcRenderer.invoke('file:choose-attachment', payload),
  openAttachment: (payload) => ipcRenderer.invoke('file:open-attachment', payload),
  exportExcel: (payload) => ipcRenderer.invoke('file:export-excel', payload),
  exportReportPdf: (payload) => ipcRenderer.invoke('file:export-report-pdf', payload),
  backupDatabase: (payload) => ipcRenderer.invoke('file:backup-database', payload),
  getPrinterConfiguration: (payload) => ipcRenderer.invoke('printer:configuration', payload),
  savePrinterConfiguration: (payload) => ipcRenderer.invoke('printer:save-configuration', payload),
  printThermalReceipt: (payload) => ipcRenderer.invoke('printer:print-receipt', payload),
  getUpdateStatus: () => ipcRenderer.invoke('updates:status'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  onUpdateStatus: (callback) => {
    const listener = (_event, status) => callback(status)
    ipcRenderer.on('updates:status', listener)
    return () => ipcRenderer.removeListener('updates:status', listener)
  },
})
