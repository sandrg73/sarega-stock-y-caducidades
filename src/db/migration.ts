import { getDB, writeTransaction } from './connection';
import {
  Empresa,
  Establecimiento,
  Proveedor,
  MateriaPrima,
  Lote,
  Movimiento,
  Documento,
  AuditLog,
  Configuracion,
  AlertaConfig,
  generateId,
  nowISO,
  CONFIG_KEYS,
} from './schema';

/** Tipos de datos del antiguo localStorage (para migración) */
interface LegacyEmpresa {
  id: string;
  nombre: string;
  cif: string;
  direccion?: string;
  telefono?: string;
  email?: string;
  logo?: string;
  activa: boolean;
  createdAt: string;
  updatedAt: string;
}

interface LegacyEstablecimiento {
  id: string;
  empresaId: string;
  nombre: string;
  direccion?: string;
  telefono?: string;
  email?: string;
  responsable?: string;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
}

interface LegacyProveedor {
  id: string;
  empresaId: string;
  nombre: string;
  cif?: string;
  direccion?: string;
  telefono?: string;
  email?: string;
  contacto?: string;
  notas?: string;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
}

interface LegacyMateriaPrima {
  id: string;
  empresaId: string;
  nombre: string;
  descripcion?: string;
  unidad: string;
  categoria?: string;
  alergenos?: string[];
  proveedorPreferidoId?: string;
  stockMinimo?: number;
  stockMaximo?: number;
  diasAlertaCaducidad: number;
  activa: boolean;
  createdAt: string;
  updatedAt: string;
}

interface LegacyLote {
  id: string;
  empresaId: string;
  establecimientoId: string;
  materiaPrimaId: string;
  proveedorId?: string;
  numeroLote: string;
  fechaEntrada: string;
  fechaCaducidad: string;
  cantidadInicial: number;
  cantidadActual: number;
  unidad: string;
  ubicacion?: string;
  temperatura?: number;
  observaciones?: string;
  estado: 'disponible' | 'reservado' | 'consumido' | 'caducado' | 'merma';
  costeUnitario?: number;
  documentoEntradaId?: string;
  createdAt: string;
  updatedAt: string;
}

interface LegacyMovimiento {
  id: string;
  empresaId: string;
  establecimientoId: string;
  loteId: string;
  materiaPrimaId: string;
  tipo: 'entrada' | 'salida' | 'merma' | 'ajuste' | 'transferencia' | 'devolucion';
  cantidad: number;
  cantidadAnterior: number;
  cantidadPosterior: number;
  unidad: string;
  motivo?: string;
  referencia?: string;
  usuarioId?: string;
  documentoId?: string;
  costeTotal?: number;
  createdAt: string;
  updatedAt: string;
}

interface LegacyDocumento {
  id: string;
  empresaId: string;
  establecimientoId: string;
  tipo: 'factura' | 'albaran' | 'parte_trabajo' | 'certificado' | 'otro';
  numero: string;
  fecha: string;
  proveedorId?: string;
  importe?: number;
  archivo?: string;
  descripcion?: string;
  relacionadoCon?: { tipo: 'lote' | 'movimiento'; id: string }[];
  createdAt: string;
  updatedAt: string;
}

interface LegacyConfiguracion {
  clave: string;
  valor: string;
  descripcion?: string;
  empresaId?: string;
}

interface LegacyAlertaConfig {
  id: string;
  empresaId: string;
  establecimientoId?: string;
  tipo: 'stock_bajo' | 'caducidad_proxima' | 'caducado' | 'merma_alta' | 'sin_movimiento';
  habilitada: boolean;
  umbral?: number;
  destinatarios?: string[];
  frecuencia: 'inmediata' | 'diaria' | 'semanal';
  ultimaEjecucion?: string;
  createdAt: string;
  updatedAt: string;
}

/** Mapeo de claves localStorage antiguas a nuevas entidades */
const LEGACY_KEYS = {
  empresas: 'sarega_empresas',
  establecimientos: 'sarega_establecimientos',
  proveedores: 'sarega_proveedores',
  materiasPrimas: 'sarega_materias_primas',
  lotes: 'sarega_lotes',
  movimientos: 'sarega_movimientos',
  documentos: 'sarega_documentos',
  configuracion: 'sarega_configuracion',
  alertasConfig: 'sarega_alertas_config',
  // Claves que se ignoran (se recalculan o son UI state)
  // 'sarega_ultima_empresa', 'sarega_ultimo_establecimiento', etc.
} as const;

/**
 * Lee todos los datos del localStorage legado
 */
export function readLegacyData(): Record<string, unknown[]> {
  const data: Record<string, unknown[]> = {};
  for (const [entity, key] of Object.entries(LEGACY_KEYS)) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        data[entity] = JSON.parse(raw);
        console.log(`[Migration] Read ${data[entity].length} ${entity} from localStorage`);
      } else {
        data[entity] = [];
      }
    } catch (e) {
      console.error(`[Migration] Error reading ${key}:`, e);
      data[entity] = [];
    }
  }
  return data;
}

/**
 * Valida integridad referencial básica antes de migrar
 */
function validateLegacyData(data: Record<string, unknown[]>): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const empresas = data.empresas as LegacyEmpresa[];
  const establecimientos = data.establecimientos as LegacyEstablecimiento[];
  const proveedores = data.proveedores as LegacyProveedor[];
  const materiasPrimas = data.materiasPrimas as LegacyMateriaPrima[];
  const lotes = data.lotes as LegacyLote[];
  const movimientos = data.movimientos as LegacyMovimiento[];

  const empresaIds = new Set(empresas.map(e => e.id));
  const establecimientoIds = new Set(establecimientos.map(e => e.id));
  const proveedorIds = new Set(proveedores.map(p => p.id));
  const mpIds = new Set(materiasPrimas.map(m => m.id));
  const loteIds = new Set(lotes.map(l => l.id));

  // Verificar establecimientos -> empresa
  for (const est of establecimientos) {
    if (!empresaIds.has(est.empresaId)) {
      errors.push(`Establecimiento ${est.id} referencia empresa inexistente ${est.empresaId}`);
    }
  }

  // Verificar proveedores -> empresa
  for (const prov of proveedores) {
    if (!empresaIds.has(prov.empresaId)) {
      errors.push(`Proveedor ${prov.id} referencia empresa inexistente ${prov.empresaId}`);
    }
  }

  // Verificar materias primas -> empresa, proveedor
  for (const mp of materiasPrimas) {
    if (!empresaIds.has(mp.empresaId)) {
      errors.push(`Materia prima ${mp.id} referencia empresa inexistente ${mp.empresaId}`);
    }
    if (mp.proveedorPreferidoId && !proveedorIds.has(mp.proveedorPreferidoId)) {
      errors.push(`Materia prima ${mp.id} referencia proveedor preferido inexistente ${mp.proveedorPreferidoId}`);
    }
  }

  // Verificar lotes -> empresa, establecimiento, materia prima, proveedor
  for (const lote of lotes) {
    if (!empresaIds.has(lote.empresaId)) {
      errors.push(`Lote ${lote.id} referencia empresa inexistente ${lote.empresaId}`);
    }
    if (!establecimientoIds.has(lote.establecimientoId)) {
      errors.push(`Lote ${lote.id} referencia establecimiento inexistente ${lote.establecimientoId}`);
    }
    if (!mpIds.has(lote.materiaPrimaId)) {
      errors.push(`Lote ${lote.id} referencia materia prima inexistente ${lote.materiaPrimaId}`);
    }
    if (lote.proveedorId && !proveedorIds.has(lote.proveedorId)) {
      errors.push(`Lote ${lote.id} referencia proveedor inexistente ${lote.proveedorId}`);
    }
  }

  // Verificar movimientos -> lote, materia prima
  for (const mov of movimientos) {
    if (!loteIds.has(mov.loteId)) {
      errors.push(`Movimiento ${mov.id} referencia lote inexistente ${mov.loteId}`);
    }
    if (!mpIds.has(mov.materiaPrimaId)) {
      errors.push(`Movimiento ${mov.id} referencia materia prima inexistente ${mov.materiaPrimaId}`);
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Crea empresa y establecimiento por defecto si no existen datos
 */
async function ensureDefaultEmpresa(db: Awaited<ReturnType<typeof getDB>>): Promise<{ empresaId: string; establecimientoId: string }> {
  // Buscar si ya hay una empresa
  const existingEmpresa = await db.getAll('empresas');
  if (existingEmpresa.length > 0) {
    const emp = existingEmpresa[0];
    const est = await db.getAllFromIndex('establecimientos', 'by-empresa', emp.id);
    return { empresaId: emp.id, establecimientoId: est[0]?.id || '' };
  }

  // Crear empresa por defecto
  const empresaId = generateId('emp', 'default');
  const establecimientoId = generateId('est', 'default');
  const now = nowISO();

  const empresa: Empresa = {
    id: empresaId,
    nombre: 'Mi Empresa',
    cif: 'B00000000',
    activa: true,
    createdAt: now,
    updatedAt: now,
  };

  const establecimiento: Establecimiento = {
    id: establecimientoId,
    empresaId,
    nombre: 'Establecimiento Principal',
    activo: true,
    createdAt: now,
    updatedAt: now,
  };

  await db.put('empresas', empresa);
  await db.put('establecimientos', establecimiento);

  // Guardar como defaults en configuración
  await db.put('configuracion', {
    id: generateId('cfg', CONFIG_KEYS.EMPRESA_DEFAULT),
    empresaId,
    clave: CONFIG_KEYS.EMPRESA_DEFAULT,
    valor: JSON.stringify(empresaId),
    createdAt: now,
    updatedAt: now,
  });
  await db.put('configuracion', {
    id: generateId('cfg', CONFIG_KEYS.ESTABLECIMIENTO_DEFAULT),
    empresaId,
    clave: CONFIG_KEYS.ESTABLECIMIENTO_DEFAULT,
    valor: JSON.stringify(establecimientoId),
    createdAt: now,
    updatedAt: now,
  });

  console.log('[Migration] Created default empresa and establecimiento');
  return { empresaId, establecimientoId };
}

/**
 * Migra empresas
 */
async function migrateEmpresas(db: Awaited<ReturnType<typeof getDB>>, legacy: LegacyEmpresa[]): Promise<Map<string, string>> {
  const idMap = new Map<string, string>(); // legacyId -> newId (normalmente mismo ID)
  for (const emp of legacy) {
    const empresa: Empresa = {
      id: emp.id,
      nombre: emp.nombre,
      cif: emp.cif,
      direccion: emp.direccion,
      telefono: emp.telefono,
      email: emp.email,
      logo: emp.logo,
      activa: emp.activa,
      createdAt: emp.createdAt,
      updatedAt: emp.updatedAt,
    };
    await db.put('empresas', empresa);
    idMap.set(emp.id, emp.id);
  }
  return idMap;
}

/**
 * Migra establecimientos
 */
async function migrateEstablecimientos(
  db: Awaited<ReturnType<typeof getDB>>,
  legacy: LegacyEstablecimiento[],
  empresaIdMap: Map<string, string>
): Promise<Map<string, string>> {
  const idMap = new Map<string, string>();
  for (const est of legacy) {
    const newEmpresaId = empresaIdMap.get(est.empresaId) || est.empresaId;
    const establecimiento: Establecimiento = {
      id: est.id,
      empresaId: newEmpresaId,
      nombre: est.nombre,
      direccion: est.direccion,
      telefono: est.telefono,
      email: est.email,
      responsable: est.responsable,
      activo: est.activo,
      createdAt: est.createdAt,
      updatedAt: est.updatedAt,
    };
    await db.put('establecimientos', establecimiento);
    idMap.set(est.id, est.id);
  }
  return idMap;
}

/**
 * Migra proveedores
 */
async function migrateProveedores(
  db: Awaited<ReturnType<typeof getDB>>,
  legacy: LegacyProveedor[],
  empresaIdMap: Map<string, string>
): Promise<Map<string, string>> {
  const idMap = new Map<string, string>();
  for (const prov of legacy) {
    const newEmpresaId = empresaIdMap.get(prov.empresaId) || prov.empresaId;
    const proveedor: Proveedor = {
      id: prov.id,
      empresaId: newEmpresaId,
      nombre: prov.nombre,
      cif: prov.cif,
      direccion: prov.direccion,
      telefono: prov.telefono,
      email: prov.email,
      contacto: prov.contacto,
      notas: prov.notas,
      activo: prov.activo,
      createdAt: prov.createdAt,
      updatedAt: prov.updatedAt,
    };
    await db.put('proveedores', proveedor);
    idMap.set(prov.id, prov.id);
  }
  return idMap;
}

/**
 * Migra materias primas
 */
async function migrateMateriasPrimas(
  db: Awaited<ReturnType<typeof getDB>>,
  legacy: LegacyMateriaPrima[],
  empresaIdMap: Map<string, string>,
  proveedorIdMap: Map<string, string>
): Promise<Map<string, string>> {
  const idMap = new Map<string, string>();
  for (const mp of legacy) {
    const newEmpresaId = empresaIdMap.get(mp.empresaId) || mp.empresaId;
    const newProveedorId = mp.proveedorPreferidoId ? proveedorIdMap.get(mp.proveedorPreferidoId) : undefined;
    const materiaPrima: MateriaPrima = {
      id: mp.id,
      empresaId: newEmpresaId,
      nombre: mp.nombre,
      descripcion: mp.descripcion,
      unidad: mp.unidad,
      categoria: mp.categoria,
      alergenos: mp.alergenos,
      proveedorPreferidoId: newProveedorId,
      stockMinimo: mp.stockMinimo,
      stockMaximo: mp.stockMaximo,
      diasAlertaCaducidad: mp.diasAlertaCaducidad,
      activa: mp.activa,
      createdAt: mp.createdAt,
      updatedAt: mp.updatedAt,
    };
    await db.put('materiasPrimas', materiaPrima);
    idMap.set(mp.id, mp.id);
  }
  return idMap;
}

/**
 * Migra lotes
 */
async function migrateLotes(
  db: Awaited<ReturnType<typeof getDB>>,
  legacy: LegacyLote[],
  empresaIdMap: Map<string, string>,
  establecimientoIdMap: Map<string, string>,
  mpIdMap: Map<string, string>,
  proveedorIdMap: Map<string, string>
): Promise<Map<string, string>> {
  const idMap = new Map<string, string>();
  for (const lote of legacy) {
    const newEmpresaId = empresaIdMap.get(lote.empresaId) || lote.empresaId;
    const newEstablecimientoId = establecimientoIdMap.get(lote.establecimientoId) || lote.establecimientoId;
    const newMpId = mpIdMap.get(lote.materiaPrimaId) || lote.materiaPrimaId;
    const newProvId = lote.proveedorId ? proveedorIdMap.get(lote.proveedorId) : undefined;

    const newLote: Lote = {
      id: lote.id,
      empresaId: newEmpresaId,
      establecimientoId: newEstablecimientoId,
      materiaPrimaId: newMpId,
      proveedorId: newProvId,
      numeroLote: lote.numeroLote,
      fechaEntrada: lote.fechaEntrada,
      fechaCaducidad: lote.fechaCaducidad,
      cantidadInicial: lote.cantidadInicial,
      cantidadActual: lote.cantidadActual,
      unidad: lote.unidad,
      ubicacion: lote.ubicacion,
      temperatura: lote.temperatura,
      observaciones: lote.observaciones,
      estado: lote.estado,
      costeUnitario: lote.costeUnitario,
      documentoEntradaId: lote.documentoEntradaId,
      createdAt: lote.createdAt,
      updatedAt: lote.updatedAt,
    };
    await db.put('lotes', newLote);
    idMap.set(lote.id, lote.id);
  }
  return idMap;
}

/**
 * Migra movimientos
 */
async function migrateMovimientos(
  db: Awaited<ReturnType<typeof getDB>>,
  legacy: LegacyMovimiento[],
  empresaIdMap: Map<string, string>,
  establecimientoIdMap: Map<string, string>,
  loteIdMap: Map<string, string>,
  mpIdMap: Map<string, string>
): Promise<void> {
  for (const mov of legacy) {
    const newEmpresaId = empresaIdMap.get(mov.empresaId) || mov.empresaId;
    const newEstablecimientoId = establecimientoIdMap.get(mov.establecimientoId) || mov.establecimientoId;
    const newLoteId = loteIdMap.get(mov.loteId) || mov.loteId;
    const newMpId = mpIdMap.get(mov.materiaPrimaId) || mov.materiaPrimaId;

    const movimiento: Movimiento = {
      id: mov.id,
      empresaId: newEmpresaId,
      establecimientoId: newEstablecimientoId,
      loteId: newLoteId,
      materiaPrimaId: newMpId,
      tipo: mov.tipo,
      cantidad: mov.cantidad,
      cantidadAnterior: mov.cantidadAnterior,
      cantidadPosterior: mov.cantidadPosterior,
      unidad: mov.unidad,
      motivo: mov.motivo,
      referencia: mov.referencia,
      usuarioId: mov.usuarioId,
      documentoId: mov.documentoId,
      costeTotal: mov.costeTotal,
      createdAt: mov.createdAt,
      updatedAt: mov.updatedAt,
    };
    await db.put('movimientos', movimiento);
  }
}

/**
 * Migra documentos
 */
async function migrateDocumentos(
  db: Awaited<ReturnType<typeof getDB>>,
  legacy: LegacyDocumento[],
  empresaIdMap: Map<string, string>,
  establecimientoIdMap: Map<string, string>,
  proveedorIdMap: Map<string, string>
): Promise<void> {
  for (const doc of legacy) {
    const newEmpresaId = empresaIdMap.get(doc.empresaId) || doc.empresaId;
    const newEstablecimientoId = establecimientoIdMap.get(doc.establecimientoId) || doc.establecimientoId;
    const newProvId = doc.proveedorId ? proveedorIdMap.get(doc.proveedorId) : undefined;

    const documento: Documento = {
      id: doc.id,
      empresaId: newEmpresaId,
      establecimientoId: newEstablecimientoId,
      tipo: doc.tipo,
      numero: doc.numero,
      fecha: doc.fecha,
      proveedorId: newProvId,
      importe: doc.importe,
      archivo: doc.archivo,
      descripcion: doc.descripcion,
      relacionadoCon: doc.relacionadoCon,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
    await db.put('documentos', documento);
  }
}

/**
 * Migra configuración
 */
async function migrateConfiguracion(
  db: Awaited<ReturnType<typeof getDB>>,
  legacy: LegacyConfiguracion[],
  empresaIdMap: Map<string, string>
): Promise<void> {
  for (const cfg of legacy) {
    const empresaId = cfg.empresaId || empresaIdMap.values().next().value || '';
    if (!empresaId) continue;

    const configuracion: Configuracion = {
      id: generateId('cfg', cfg.clave, empresaId),
      empresaId,
      clave: cfg.clave,
      valor: cfg.valor,
      descripcion: cfg.descripcion,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    await db.put('configuracion', configuracion);
  }
}

/**
 * Migra alertas config
 */
async function migrateAlertasConfig(
  db: Awaited<ReturnType<typeof getDB>>,
  legacy: LegacyAlertaConfig[],
  empresaIdMap: Map<string, string>
): Promise<void> {
  for (const alerta of legacy) {
    const newEmpresaId = empresaIdMap.get(alerta.empresaId) || alerta.empresaId;
    const alertaConfig: AlertaConfig = {
      id: alerta.id,
      empresaId: newEmpresaId,
      establecimientoId: alerta.establecimientoId,
      tipo: alerta.tipo,
      habilitada: alerta.habilitada,
      umbral: alerta.umbral,
      destinatarios: alerta.destinatarios,
      frecuencia: alerta.frecuencia,
      ultimaEjecucion: alerta.ultimaEjecucion,
      createdAt: alerta.createdAt,
      updatedAt: alerta.updatedAt,
    };
    await db.put('alertasConfig', alertaConfig);
  }
}

/**
 * Función principal de migración: localStorage -> IndexedDB
 * Idempotente: se puede ejecutar múltiples veces sin duplicar datos
 */
export async function migrateFromLocalStorage(): Promise<{ success: boolean; stats: Record<string, number>; errors: string[] }> {
  console.log('[Migration] Starting migration from localStorage to IndexedDB...');

  const db = await getDB();
  const errors: string[] = [];

  try {
    // 1. Leer datos legado
    const legacyData = readLegacyData();

    // 2. Validar integridad
    const validation = validateLegacyData(legacyData);
    if (!validation.valid) {
      errors.push(...validation.errors);
      console.warn('[Migration] Validation errors (continuing anyway):', validation.errors);
    }

    // 3. Ejecutar migración en transacción
    await writeTransaction(
      ['empresas', 'establecimientos', 'proveedores', 'materiasPrimas', 'lotes', 'movimientos', 'documentos', 'configuracion', 'alertasConfig'],
      async (tx) => {
        const dbTx = tx as unknown as Awaited<ReturnType<typeof getDB>>;

        // Migrar en orden de dependencias
        const empresaIdMap = await migrateEmpresas(dbTx, legacyData.empresas as LegacyEmpresa[]);
        const establecimientoIdMap = await migrateEstablecimientos(dbTx, legacyData.establecimientos as LegacyEstablecimiento[], empresaIdMap);
        const proveedorIdMap = await migrateProveedores(dbTx, legacyData.proveedores as LegacyProveedor[], empresaIdMap);
        const mpIdMap = await migrateMateriasPrimas(dbTx, legacyData.materiasPrimas as LegacyMateriaPrima[], empresaIdMap, proveedorIdMap);
        const loteIdMap = await migrateLotes(dbTx, legacyData.lotes as LegacyLote[], empresaIdMap, establecimientoIdMap, mpIdMap, proveedorIdMap);
        await migrateMovimientos(dbTx, legacyData.movimientos as LegacyMovimiento[], empresaIdMap, establecimientoIdMap, loteIdMap, mpIdMap);
        await migrateDocumentos(dbTx, legacyData.documentos as LegacyDocumento[], empresaIdMap, establecimientoIdMap, proveedorIdMap);
        await migrateConfiguracion(dbTx, legacyData.configuracion as LegacyConfiguracion[], empresaIdMap);
        await migrateAlertasConfig(dbTx, legacyData.alertasConfig as LegacyAlertaConfig[], empresaIdMap);

        // Si no había empresas, crear defaults
        if (empresaIdMap.size === 0) {
          await ensureDefaultEmpresa(dbTx);
        }
      }
    );

    // 4. Obtener estadísticas post-migración
    const stats = await getDBStats();

    console.log('[Migration] Completed successfully:', stats);
    return { success: true, stats, errors };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error('[Migration] Failed:', error);
    return { success: false, stats: {}, errors: [msg] };
  }
}

/**
 * Verifica la migración comparando conteos
 */
export async function verifyMigration(): Promise<{ ok: boolean; details: Record<string, { legacy: number; indexeddb: number }> }> {
  const legacyData = readLegacyData();
  const stats = await getDBStats();

  const details: Record<string, { legacy: number; indexeddb: number }> = {};
  let ok = true;

  for (const [entity, legacyArray] of Object.entries(legacyData)) {
    const legacyCount = legacyArray.length;
    const indexeddbCount = stats[entity] || 0;
    details[entity] = { legacy: legacyCount, indexeddb: indexeddbCount };
    if (legacyCount !== indexeddbCount) {
      ok = false;
      console.warn(`[Migration Verify] Mismatch in ${entity}: legacy=${legacyCount}, indexeddb=${indexeddbCount}`);
    }
  }

  return { ok, details };
}

/**
 * Crea backup completo del localStorage antes de migrar
 */
export function createLegacyBackup(): string {
  const backup: Record<string, unknown> = {};
  for (const [entity, key] of Object.entries(LEGACY_KEYS)) {
    const raw = localStorage.getItem(key);
    if (raw) {
      try {
        backup[entity] = JSON.parse(raw);
      } catch {
        backup[entity] = raw;
      }
    }
  }
  // Incluir también claves sueltas que puedan ser relevantes
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('sarega_') && !Object.values(LEGACY_KEYS).includes(key as any)) {
      const raw = localStorage.getItem(key);
      if (raw) backup[key] = raw;
    }
  }
  return JSON.stringify(backup, null, 2);
}

/**
 * Descarga el backup como archivo JSON
 */
export function downloadLegacyBackup(filename = `sarega-backup-${new Date().toISOString().split('T')[0]}.json`): void {
  const blob = new Blob([createLegacyBackup()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}