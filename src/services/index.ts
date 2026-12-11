export { stockService } from './stockService';
export { alertasService } from './alertasService';
export { backupService } from './backupService';

export type { ConsumoRequest, ConsumoResult, EntradaRequest, EntradaResult } from './stockService';
export type { Alerta, AlertaStockBajo, AlertaCaducidadProxima, AlertaCaducado, AlertaMermaAlta, AlertaSinMovimiento } from './alertasService';
export type { BackupOptions, BackupMetadata } from './backupService';