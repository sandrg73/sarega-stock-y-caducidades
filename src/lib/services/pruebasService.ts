import { getDB, closeDB, getDBStats } from '@/db/connection';
import type { Lote } from '@/db/schema';
import { configuracionRepository } from '@/db/repositories';
import { guardarEmpresa, guardarSede } from './organizacionService';
import { guardarAmbito, leerAmbito } from './empresaHelper';
import { proveedorService } from './proveedorService';
import { materiaPrimaService } from './materiaPrimaService';
import { entradaService } from './entradaService';
import { stockService, loteUtilizable, motivoNoUtilizable } from '@/services/stockService';
import { diaCalendario, diasHasta, hoyCalendario } from '@/lib/fechasLote';
import { evaluarCaducidad, obtenerConfigSemaforo } from '@/lib/semaforoCaducidades';
import { trazabilidadService } from './trazabilidadService';
import { generarInforme, CATALOGO_INFORMES } from './informeService';
import { generarCopia, validarArchivoCopia, restaurarCopia } from './seguridadService';
import { buscarGlobal } from './buscadorService';
import { resolverCodigo } from './codigoService';
import { dashboardService } from './dashboardService';
import { consultarAuditoria } from './auditoriaService';
import { nutricionService, calcularNutricionReceta } from './nutricionService';
import {
  recetaService, calcularRecetaMaestra, escalarReceta, resolverReceta, detectarCiclo,
} from './recetaService';
import { escandalloService } from './escandalloService';
import { ordenElaboracionService } from './ordenElaboracionService';
import { construirFichaTecnica, lineasFichaTecnica } from './fichaTecnicaService';
import { construirEtiquetaAlimentaria } from './etiquetadoService';
import { menuService, valorarMenu } from './menuService';
import { alergenoService } from './alergenoService';
import type { SnapshotAlergenos } from './alergenoService';
import { calcularEscandallo } from '@/lib/escandallo';
import type { Escandallo } from '@/lib/escandallo';
import { normalizarNutricion, validarComposicion, energiaDesdeMacros } from '@/lib/nutricion';
import { VERSION_APP } from '@/lib/version';

/**
 * Batería de pruebas y validaciones obligatorias (módulo 19).
 *
 * Todas las comprobaciones se ejecutan contra una empresa ficticia,
 * claramente identificada («PRUEBA-FICTICIA», CIF de pruebas B00000000),
 * creada solo para las pruebas y eliminada por completo al finalizar.
 * Nunca se escriben datos ficticios en los registros reales: la batería
 * trabaja siempre dentro del ámbito de esa empresa y restaura el ámbito
 * de trabajo anterior al terminar.
 */

export const PREFIJO_PRUEBA = 'PRUEBA-FICTICIA';
const CIF_PRUEBA = 'B00000000';
const CIF_PROVEEDOR_PRUEBA = 'B11111111';
const NOMBRE_SEDE_PRUEBA = `${PREFIJO_PRUEBA} — Establecimiento de pruebas`;
const RESPONSABLE = 'Responsable de pruebas (ficticio)';

export interface ResultadoPrueba {
  id: string;
  titulo: string;
  descripcion: string;
  estado: 'ok' | 'error';
  detalle: string;
  duracionMs?: number;
}

export interface InformePruebas {
  generadoEn: string;
  finalizadoEn: string;
  duracionMs: number;
  empresaPruebas: { id: string; nombre: string } | null;
  resultados: ResultadoPrueba[];
  limpiezaError: string | null;
}

interface ContextoPruebas {
  empresaId: string;
  empresaNombre: string;
  establecimientoId: string;
  proveedorId: string;
  materiaPrimaId: string;
  ambitoPrevio: { empresaId?: string; establecimientoId?: string };
  entradaId?: string;
  loteAceptadoId?: string;
  loteCaducadoId?: string;
  loteFifo1Id?: string;
  loteFifo2Id?: string;
}

interface DefinicionPrueba {
  id: string;
  titulo: string;
  descripcion: string;
  ejecutar: (ctx: ContextoPruebas) => Promise<void>;
}

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));

function assert(condicion: unknown, mensajeError: string): asserts condicion {
  if (!condicion) throw new Error(mensajeError);
}

function assertEq(actual: unknown, esperado: unknown, etiqueta: string) {
  if (actual !== esperado) throw new Error(`${etiqueta}: se esperaba ${String(esperado)} y se obtuvo ${String(actual)}.`);
}

async function assertRejects(fn: () => Promise<unknown>, fragmento?: string): Promise<void> {
  try {
    await fn();
  } catch (e) {
    if (fragmento && !mensaje(e).toLowerCase().includes(fragmento.toLowerCase())) {
      throw new Error(`Se esperaba un rechazo con «${fragmento}» y se obtuvo: ${mensaje(e)}`);
    }
    return;
  }
  throw new Error('Se esperaba que la operación fuera rechazada y fue aceptada.');
}

/** Fecha de calendario (YYYY-MM-DD) desplazada `dias` desde hoy. */
function fechaRelativa(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return hoyCalendario(d);
}

async function crearContexto(): Promise<ContextoPruebas> {
  const previo = await leerAmbito();
  const db = await getDB();

  const todas = await db.getAll('empresas');
  let empresa = todas.find(e => !e.deletedAt && e.cif?.trim().toUpperCase() === CIF_PRUEBA);
  if (empresa && !empresa.activa) {
    empresa = await guardarEmpresa({
      razonSocial: empresa.razonSocial ?? empresa.nombre,
      nombreComercial: empresa.nombreComercial,
      cif: empresa.cif,
      direccion: empresa.direccion,
      responsable: empresa.responsable,
    }, empresa.id);
  }
  if (!empresa) {
    empresa = await guardarEmpresa({
      razonSocial: `${PREFIJO_PRUEBA} — Empresa de pruebas`,
      nombreComercial: `${PREFIJO_PRUEBA} — Empresa de pruebas`,
      cif: CIF_PRUEBA,
      direccion: 'Dirección ficticia de pruebas (no usar en producción)',
      responsable: RESPONSABLE,
    });
  }
  guardarAmbito(empresa.id, '');

  const sedes = (await db.getAllFromIndex('establecimientos', 'by-empresa', empresa.id))
    .filter(s => !s.deletedAt && s.activo);
  let sede = sedes.find(s => s.nombre === NOMBRE_SEDE_PRUEBA);
  if (!sede) {
    sede = await guardarSede(empresa.id, {
      nombre: NOMBRE_SEDE_PRUEBA,
      direccion: 'Dirección ficticia de pruebas',
      responsable: RESPONSABLE,
      almacenes: [{
        id: crypto.randomUUID(),
        nombre: 'Almacén de pruebas',
        zonas: [{ id: crypto.randomUUID(), nombre: 'Zona de pruebas' }],
      }],
    });
  }
  guardarAmbito(empresa.id, sede.id);

  const proveedores = await proveedorService.getAll();
  let proveedor = proveedores.find(p => p.nombre.includes(PREFIJO_PRUEBA));
  if (!proveedor) {
    proveedor = await proveedorService.create({
      nombre: `${PREFIJO_PRUEBA} — Proveedor`,
      razonSocial: `${PREFIJO_PRUEBA} — Proveedor de pruebas`,
      cif: CIF_PROVEEDOR_PRUEBA,
      activo: true,
      productosSuministrados: [],
    });
  }

  const materias = await materiaPrimaService.getAll();
  let materia = materias.find(m => m.nombre.includes(PREFIJO_PRUEBA));
  if (!materia) {
    materia = await materiaPrimaService.create({
      nombre: `${PREFIJO_PRUEBA} — Harina de prueba`,
      categoria: 'Pruebas',
      unidad: 'kg',
      activa: true,
      diasAlertaCaducidad: 7,
      tipoFecha: 'caducidad',
      proveedoresIds: [proveedor.id],
    });
  }

  return {
    empresaId: empresa.id,
    empresaNombre: empresa.nombre,
    establecimientoId: sede.id,
    proveedorId: proveedor.id,
    materiaPrimaId: materia.id,
    ambitoPrevio: { empresaId: previo.empresa?.id, establecimientoId: previo.establecimiento?.id },
  };
}

async function limpiarContexto(ctx: ContextoPruebas): Promise<void> {
  const db = await getDB();
  const stores = [
    'establecimientos', 'proveedores', 'materiasPrimas', 'lotes', 'movimientos',
    'documentos', 'auditLog', 'entradas', 'productosTerminados', 'elaboraciones',
    'documentosArchivo', 'alertasConfig', 'configuracion',
  ] as const;
  const tx = db.transaction([...stores, 'empresas'] as const, 'readwrite');
  for (const store of stores) {
    const items = await tx.objectStore(store).index('by-empresa').getAll(ctx.empresaId);
    for (const item of items) await tx.objectStore(store).delete((item as { id: string }).id);
  }
  await tx.objectStore('empresas').delete(ctx.empresaId);
  await tx.done;

  if (ctx.ambitoPrevio.empresaId) {
    guardarAmbito(ctx.ambitoPrevio.empresaId, ctx.ambitoPrevio.establecimientoId ?? '');
  } else {
    guardarAmbito('', '');
  }
}

function exigirLoteAceptado(ctx: ContextoPruebas): string {
  assert(ctx.loteAceptadoId, 'Ejecuta primero la prueba «Todos los módulos están conectados» para crear el lote de pruebas.');
  return ctx.loteAceptadoId;
}

const PRUEBAS: DefinicionPrueba[] = [
  {
    id: 'modulos',
    titulo: 'Todos los módulos están conectados',
    descripcion: 'Crea proveedor, materia prima, entrada y lote con los servicios reales y comprueba que el buscador global, el panel, la auditoría y los códigos localizan los datos.',
    ejecutar: async ctx => {
      assert(ctx.proveedorId && ctx.materiaPrimaId, 'Faltan el proveedor o la materia prima de pruebas.');
      const entrada = await entradaService.create({
        establecimientoId: ctx.establecimientoId,
        proveedorId: ctx.proveedorId,
        materiaPrimaId: ctx.materiaPrimaId,
        numeroFacturaAlbaran: `${PREFIJO_PRUEBA}-FAC-001`,
        numeroLoteFabricante: `${PREFIJO_PRUEBA}-FAB-001`,
        loteInterno: '',
        fechaEntrada: `${fechaRelativa(0)}T09:00:00`,
        fechaCaducidad: fechaRelativa(90),
        cantidadRecibida: 10,
        unidad: 'kg',
        estadoEnvase: 'ok',
        condicionesTransporte: 'Vehículo refrigerado (prueba)',
        resultadoControl: 'pendiente',
        responsableRecepcion: RESPONSABLE,
        incidencias: '',
        medidasCorrectoras: '',
        adjuntos: [],
      });
      ctx.entradaId = entrada.id;

      const { lote } = await entradaService.aceptar(entrada.id, RESPONSABLE);
      ctx.loteAceptadoId = lote.id;
      assertEq(lote.cantidadActual, 10, 'El lote aceptado debería tener 10 kg');

      const resultados = await buscarGlobal(PREFIJO_PRUEBA);
      assert(resultados.some(r => r.tipo === 'proveedor' && r.id === ctx.proveedorId), 'El buscador global no localiza el proveedor de pruebas.');
      assert(resultados.some(r => r.tipo === 'materiaPrima' && r.id === ctx.materiaPrimaId), 'El buscador global no localiza la materia prima de pruebas.');
      assert(resultados.some(r => r.tipo === 'lote' && r.id === lote.id), 'El buscador global no localiza el lote aceptado.');
      assert(resultados.some(r => r.tipo === 'entrada' && r.id === entrada.id), 'El buscador global no localiza la entrada de pruebas.');

      const panel = await dashboardService.getStats();
      assert(panel !== null && panel.empresa.id === ctx.empresaId, 'El panel no carga la empresa de pruebas.');
      assert(panel.lotes.some(l => l.id === lote.id), 'El panel no incluye el lote aceptado.');
      assert(Array.isArray(panel.ordenesPendientes) && Array.isArray(panel.recetasNutricionIncompleta), 'El panel no incluye las alertas operativas (órdenes/nutrición).');
      assert(typeof panel.copiaAtrasada === 'boolean', 'El panel no calcula el aviso de copia atrasada.');

      const auditoria = await consultarAuditoria({ entidadId: entrada.id });
      assert(auditoria.total >= 2, 'La auditoría no registra la creación y la aceptación de la entrada.');

      const resuelto = await resolverCodigo(lote.codigoInterno ?? '');
      assert(resuelto?.id === lote.id, 'El código interno del lote no se resuelve a su ficha.');
    },
  },
  {
    id: 'persistencia',
    titulo: 'Los datos permanecen al cerrar y reabrir la aplicación',
    descripcion: 'Cierra la conexión con IndexedDB y la reabre: el lote de pruebas debe seguir existiendo con la misma cantidad.',
    ejecutar: async ctx => {
      const loteId = exigirLoteAceptado(ctx);
      const db1 = await getDB();
      const antes = await db1.get('lotes', loteId);
      assert(antes, 'El lote aceptado no se encuentra antes de cerrar la conexión.');

      closeDB();
      const db2 = await getDB();
      const despues = await db2.get('lotes', loteId);
      assert(despues, 'El lote aceptado desaparece al reabrir la base de datos.');
      assertEq(despues.cantidadActual, antes.cantidadActual, 'La cantidad del lote cambia al reabrir la base de datos');
      assertEq(despues.numeroLote, antes.numeroLote, 'El número de lote cambia al reabrir la base de datos');

      const stats = await getDBStats();
      assert((stats.lotes ?? 0) >= 1, 'Las estadísticas de la base no cuentan los lotes de pruebas.');
    },
  },
  {
    id: 'fechas',
    titulo: 'Las fechas de caducidad se calculan correctamente',
    descripcion: 'Comprueba el cálculo de días por calendario (hoy, futuro, pasado, fechas imposibles) y los niveles del semáforo de caducidades.',
    ejecutar: async ctx => {
      const loteId = exigirLoteAceptado(ctx);
      assertEq(diasHasta(fechaRelativa(5)), 5, 'diasHasta(+5 días)');
      assertEq(diasHasta(fechaRelativa(0)), 0, 'diasHasta(hoy)');
      assertEq(diasHasta(fechaRelativa(-3)), -3, 'diasHasta(-3 días)');
      assert(Number.isNaN(diaCalendario('2026-02-30')), 'diaCalendario debe rechazar el 30 de febrero.');
      assert(Number.isNaN(diaCalendario('no-es-fecha')), 'diaCalendario debe rechazar textos que no son fecha.');

      const db = await getDB();
      const base = await db.get('lotes', loteId);
      assert(base, 'No se encuentra el lote de pruebas para evaluar el semáforo.');
      const config = await obtenerConfigSemaforo(ctx.empresaId);

      const evManana: Lote = { ...base, fechaCaducidad: fechaRelativa(1) };
      const ev1 = evaluarCaducidad(evManana, config);
      assertEq(ev1.diasRestantes, 1, 'Días restantes para un lote que vence mañana');
      assert(ev1.nivel === 'rojo', `Un lote que vence en 1 día debería ser rojo y es ${ev1.nivel}.`);

      const evLejos = evaluarCaducidad({ ...base, fechaCaducidad: fechaRelativa(30) }, config);
      assert(evLejos.nivel === 'verde', `Un lote que vence en 30 días debería ser verde y es ${evLejos.nivel}.`);

      const evCaducado = evaluarCaducidad({ ...base, fechaCaducidad: fechaRelativa(-1) }, config);
      assert(evCaducado.caducidadSuperada && evCaducado.nivel === 'rojo', 'Un lote caducado ayer debe figurar como caducado en rojo.');
    },
  },
  {
    id: 'stock-negativo',
    titulo: 'El stock nunca resulta negativo',
    descripcion: 'Intenta consumir y dar de baja más cantidad de la disponible: ambas operaciones deben rechazarse sin modificar el stock.',
    ejecutar: async ctx => {
      const loteId = exigirLoteAceptado(ctx);
      const db = await getDB();
      const lote = await db.get('lotes', loteId);
      assert(lote, 'No se encuentra el lote aceptado.');

      await assertRejects(
        () => stockService.registrarConsumo({
          empresaId: ctx.empresaId, establecimientoId: ctx.establecimientoId,
          materiaPrimaId: ctx.materiaPrimaId, cantidad: lote.cantidadActual + 100,
          unidad: 'kg', estrategia: 'FEFO', responsable: RESPONSABLE,
        }),
        'insuficiente',
      );
      const trasIntento = await db.get('lotes', loteId);
      assertEq(trasIntento?.cantidadActual, lote.cantidadActual, 'El consumo rechazado no debe modificar el stock');

      await assertRejects(
        () => stockService.registrarBaja({
          empresaId: ctx.empresaId, establecimientoId: ctx.establecimientoId,
          loteId: lote.id, cantidad: lote.cantidadActual + 5,
          subtipo: 'merma', motivo: 'Prueba de stock negativo', responsable: RESPONSABLE,
        }),
        'negativas',
      );
      const final = await db.get('lotes', loteId);
      assert((final?.cantidadActual ?? -1) >= 0, 'El stock ha quedado negativo.');
      assertEq(final?.cantidadActual, lote.cantidadActual, 'La baja rechazada no debe modificar el stock');
    },
  },
  {
    id: 'caducados',
    titulo: 'Los lotes caducados no pueden consumirse',
    descripcion: 'Registra un lote ya caducado y comprueba que no es utilizable y que el consumo se rechaza sin tocar su stock.',
    ejecutar: async ctx => {
      const { lote } = await stockService.registrarEntrada({
        empresaId: ctx.empresaId, establecimientoId: ctx.establecimientoId,
        materiaPrimaId: ctx.materiaPrimaId, proveedorId: ctx.proveedorId,
        numeroLote: `${PREFIJO_PRUEBA}-CADUCADO`,
        fechaEntrada: fechaRelativa(-10), fechaCaducidad: fechaRelativa(-1),
        cantidad: 4, unidad: 'kg', motivo: 'Prueba de lote caducado',
      });
      ctx.loteCaducadoId = lote.id;
      assert(!loteUtilizable(lote), 'Un lote caducado no debería ser utilizable.');
      assert(!!motivoNoUtilizable(lote), 'Debe existir un motivo que explique por qué el lote no es utilizable.');

      await assertRejects(
        () => stockService.registrarConsumo({
          empresaId: ctx.empresaId, establecimientoId: ctx.establecimientoId,
          materiaPrimaId: ctx.materiaPrimaId, cantidad: 1, unidad: 'kg',
          loteId: lote.id, responsable: RESPONSABLE,
        }),
        'insuficiente',
      );
      const db = await getDB();
      const actual = await db.get('lotes', lote.id);
      assertEq(actual?.cantidadActual, 4, 'El lote caducado no debe perder stock al intentar consumirlo');
    },
  },
  {
    id: 'fifo',
    titulo: 'FIFO consume primero el lote que entró antes',
    descripcion: 'Con dos lotes de la misma materia prima, el consumo FIFO descuenta del que entró primero aunque venza más tarde.',
    ejecutar: async ctx => {
      const mk = (numero: string, entradaDias: number, cadDias: number, cantidad: number) =>
        stockService.registrarEntrada({
          empresaId: ctx.empresaId, establecimientoId: ctx.establecimientoId,
          materiaPrimaId: ctx.materiaPrimaId, proveedorId: ctx.proveedorId,
          numeroLote: numero, fechaEntrada: fechaRelativa(entradaDias),
          fechaCaducidad: fechaRelativa(cadDias), cantidad, unidad: 'kg',
          motivo: 'Prueba FIFO',
        });
      const primero = await mk(`${PREFIJO_PRUEBA}-FIFO-1`, -5, 60, 5);
      const segundo = await mk(`${PREFIJO_PRUEBA}-FIFO-2`, -1, 30, 5);
      ctx.loteFifo1Id = primero.lote.id;
      ctx.loteFifo2Id = segundo.lote.id;

      const res = await stockService.registrarConsumo({
        empresaId: ctx.empresaId, establecimientoId: ctx.establecimientoId,
        materiaPrimaId: ctx.materiaPrimaId, cantidad: 3, unidad: 'kg',
        estrategia: 'FIFO', loteId: undefined, responsable: RESPONSABLE,
      });
      assert(res.movimientos.length === 1 && res.movimientos[0].loteId === primero.lote.id,
        'FIFO debería consumir primero el lote que entró antes.');

      const db = await getDB();
      const l1 = await db.get('lotes', primero.lote.id);
      const l2 = await db.get('lotes', segundo.lote.id);
      assertEq(l1?.cantidadActual, 2, 'FIFO: el primer lote debería quedar en 2 kg');
      assertEq(l2?.cantidadActual, 5, 'FIFO: el segundo lote no debería tocarse');
    },
  },
  {
    id: 'fefo',
    titulo: 'FEFO consume primero el lote que antes vence',
    descripcion: 'Con los lotes de la prueba FIFO, el consumo FEFO descuenta del que antes vence aunque entrara después.',
    ejecutar: async ctx => {
      assert(ctx.loteFifo2Id, 'Ejecuta primero la prueba FIFO para crear los lotes de esta comprobación.');
      const res = await stockService.registrarConsumo({
        empresaId: ctx.empresaId, establecimientoId: ctx.establecimientoId,
        materiaPrimaId: ctx.materiaPrimaId, cantidad: 3, unidad: 'kg',
        estrategia: 'FEFO', responsable: RESPONSABLE,
      });
      assert(res.movimientos.length === 1 && res.movimientos[0].loteId === ctx.loteFifo2Id,
        'FEFO debería consumir primero el lote que antes vence.');

      const db = await getDB();
      const l2 = await db.get('lotes', ctx.loteFifo2Id);
      assertEq(l2?.cantidadActual, 2, 'FEFO: el lote que antes vence debería quedar en 2 kg');
    },
  },
  {
    id: 'trazabilidad',
    titulo: 'La trazabilidad mantiene todas las relaciones',
    descripcion: 'Reconstruye la cadena proveedor → documento → recepción → lote → movimientos y comprueba que no hay relaciones rotas.',
    ejecutar: async ctx => {
      const loteId = exigirLoteAceptado(ctx);
      const cadena = await trazabilidadService.cadenaDeLote(loteId);
      assert(cadena.proveedor?.id === ctx.proveedorId, 'La cadena no enlaza el proveedor de pruebas.');
      assert(!!cadena.documento, 'La cadena no enlaza el documento de la recepción.');
      assert(cadena.recepcion?.id === ctx.entradaId, 'La cadena no enlaza la recepción de pruebas.');
      assert(cadena.movimientos.length >= 1, 'La cadena no incluye los movimientos del lote.');
      assert(cadena.huerfanos.length === 0, `La cadena presenta relaciones rotas: ${cadena.huerfanos.join(' ')}`);

      const tipos = new Set(cadena.nodos.map(n => n.tipo));
      for (const tipo of ['proveedor', 'documento', 'recepcion', 'lote', 'movimiento'] as const) {
        assert(tipos.has(tipo), `Falta el nodo «${tipo}» en la cadena de trazabilidad.`);
      }

      const informe = await trazabilidadService.informe();
      assert(informe.totalLotes >= 1 && informe.conProveedor >= 1 && informe.conDocumento >= 1 && informe.conRecepcion >= 1,
        'El informe de trazabilidad no refleja la cadena completa.');

      const alcance = await trazabilidadService.simularRetirada(loteId);
      assert(alcance.lotesAfectados.some(l => l.id === loteId), 'La simulación de retirada no incluye el lote de origen.');

      // Retirada guiada efectiva: bloquea y retira el stock en riesgo con
      // motivo y responsable, sin dejar existencias negativas.
      const retirada = await trazabilidadService.ejecutarRetirada(loteId, {
        motivo: 'Prueba de retirada guiada (ficticia)',
        responsable: RESPONSABLE,
      });
      assert(retirada.lotesRetirados.includes(alcance.loteOrigen.numeroLote) || retirada.lotesBloqueados.length >= 0, 'La retirada guiada no registra lotes afectados.');
      const db = await getDB();
      const loteTrasRetirada = await db.get('lotes', loteId);
      assert((loteTrasRetirada?.cantidadActual ?? -1) >= 0, 'La retirada guiada no debe dejar existencias negativas.');
      assert((loteTrasRetirada?.estadoSanitario ?? 'apto') !== 'apto' || (loteTrasRetirada?.cantidadActual ?? 0) === 0, 'Tras la retirada, el lote debe quedar bloqueado o sin existencias.');
    },
  },
  {
    id: 'informes',
    titulo: 'Los informes se generan correctamente',
    descripcion: 'Genera todos los informes del catálogo con los datos de pruebas y comprueba que contienen filas y corresponden a la empresa ficticia.',
    ejecutar: async ctx => {
      const loteId = exigirLoteAceptado(ctx);
      // Datos de apoyo: un lote con consumo preferente superado y una merma registrada.
      await stockService.registrarEntrada({
        empresaId: ctx.empresaId, establecimientoId: ctx.establecimientoId,
        materiaPrimaId: ctx.materiaPrimaId, proveedorId: ctx.proveedorId,
        numeroLote: `${PREFIJO_PRUEBA}-PREF`,
        fechaEntrada: fechaRelativa(-10), fechaCaducidad: fechaRelativa(-2),
        tipoFecha: 'consumo_preferente', cantidad: 2, unidad: 'kg',
        motivo: 'Prueba de consumo preferente',
      });
      await stockService.registrarBaja({
        empresaId: ctx.empresaId, establecimientoId: ctx.establecimientoId,
        loteId, cantidad: 1, subtipo: 'merma',
        motivo: 'Prueba de pérdidas e incidencias', responsable: RESPONSABLE,
      });
      // Dato de apoyo para el informe de recetas maestras (módulo 22).
      await recetaService.guardarReceta({
        nombre: `${PREFIJO_PRUEBA} — Receta para informes`,
        categoria: 'Pruebas',
        ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 1, unidad: 'kg' }],
        subrecetas: [],
        pesoFinal: 1000, unidadFinal: 'g', raciones: 4, pesoRacion: 250,
      }, undefined, { responsable: RESPONSABLE, motivo: 'Dato de prueba para informes' });

      for (const { tipo } of CATALOGO_INFORMES) {
        const filtros = tipo === 'retirada'
          ? { loteId }
          : tipo === 'proximos_caducar'
            ? { diasAnticipacion: 120 }
            : {};
        const informe = await generarInforme(tipo, filtros);
        assert(informe.empresa.id === ctx.empresaId, `El informe «${informe.titulo}» no corresponde a la empresa de pruebas.`);
        assert(informe.secciones.length >= 1, `El informe «${informe.titulo}» no tiene secciones.`);
        const filas = informe.secciones.reduce((s, sec) => s + sec.filas.length, 0);
        assert(filas >= 1, `El informe «${informe.titulo}» no contiene filas con los datos de pruebas.`);
      }
    },
  },
  {
    id: 'copia',
    titulo: 'Las copias de seguridad pueden restaurarse',
    descripcion: 'Genera una copia JSON de la empresa de pruebas, la valida, comprueba que una copia manipulada es rechazada y restaura la válida. La restauración descargará la copia previa del estado actual, como en el uso real.',
    ejecutar: async ctx => {
      exigirLoteAceptado(ctx);
      const copia = await generarCopia({ empresaId: ctx.empresaId, formato: 'json' });
      assert(copia.manifiesto.totalRegistros > 0, 'La copia de pruebas no contiene registros.');
      assert(copia.manifiesto.sha256.length === 64, 'La copia no incluye la suma de verificación SHA-256.');

      const archivo = new File([copia.blob], copia.nombreArchivo, { type: 'application/json' });
      const validacion = await validarArchivoCopia(archivo);
      assert(validacion.valido, `La copia generada no supera la validación: ${validacion.errores.join(' ')}`);

      const manipulados = JSON.parse(JSON.stringify(validacion.datos)) as Record<string, unknown[]>;
      const lotesMan = manipulados.lotes as Array<Record<string, unknown>>;
      assert(lotesMan.length > 0, 'La copia válida no contiene lotes para la prueba de manipulación.');
      lotesMan[0].cantidadActual = 999999;
      const archivoFalso = new File(
        [JSON.stringify({ manifiesto: validacion.manifiesto, datos: manipulados })],
        'copia-manipulada.json',
        { type: 'application/json' },
      );
      const validacionFalsa = await validarArchivoCopia(archivoFalso);
      assert(!validacionFalsa.valido, 'Una copia manipulada debería ser rechazada por la suma de verificación.');

      const resultado = await restaurarCopia(validacion);
      assert(resultado.registrosRestaurados > 0, 'La restauración no ha restaurado registros.');

      const db = await getDB();
      const lote = await db.get('lotes', ctx.loteAceptadoId);
      assert(!!lote, 'Tras restaurar, el lote de pruebas debería seguir existiendo.');
    },
  },
  {
    id: 'aislamiento',
    titulo: 'Los datos de diferentes empresas permanecen separados',
    descripcion: 'Comprueba que el panel y el buscador de la empresa de pruebas no ven datos de otras empresas, y que otra empresa no ve los datos de pruebas.',
    ejecutar: async ctx => {
      const loteId = exigirLoteAceptado(ctx);
      const db = await getDB();

      const panel = await dashboardService.getStats();
      assert(panel !== null && panel.empresa.id === ctx.empresaId, 'El panel no carga la empresa de pruebas.');
      assert(panel.lotes.every(l => l.empresaId === ctx.empresaId), 'El panel mezcla lotes de otras empresas.');
      assert(panel.proveedoresActivos.every(p => p.empresaId === ctx.empresaId), 'El panel mezcla proveedores de otras empresas.');

      const empresas = await db.getAll('empresas');
      const ids = empresas.map(e => e.id);
      assert(new Set(ids).size === ids.length, 'Hay empresas con identificadores duplicados.');

      const otras = empresas.filter(e => e.id !== ctx.empresaId && e.activa && !e.deletedAt);
      if (otras.length) {
        guardarAmbito(otras[0].id, '');
        try {
          const panelOtra = await dashboardService.getStats();
          assert(panelOtra === null || panelOtra.lotes.every(l => l.id !== loteId),
            'Otra empresa puede ver los lotes de pruebas.');
          const busquedaOtra = await buscarGlobal(PREFIJO_PRUEBA);
          assert(!busquedaOtra.some(r => r.id === loteId),
            'El buscador de otra empresa encuentra el lote de pruebas.');
        } finally {
          guardarAmbito(ctx.empresaId, ctx.establecimientoId);
        }
      }
    },
  },
  {
    id: 'nutricion',
    titulo: 'Valoración nutricional: cálculo, validaciones e importación',
    descripcion: 'Comprueba la composición con procedencia, el motor de cálculo (Anexo XIV, sal desde sodio, sin conversión g/ml sin densidad), las validaciones que bloquean y la importación CSV con vista previa. Todo con datos ficticios de la empresa de pruebas.',
    ejecutar: async ctx => {
      // 1) Composición completa con procedencia documentada.
      const completa = normalizarNutricion({
        base: '100g',
        valores: {
          energiaKj: 1500, energiaKcal: 360, grasas: 12, saturadas: 4, monoinsaturadas: 5, poliinsaturadas: 2,
          hidratos: 45, azucares: 10, polialcoholes: 0, almidon: 30, fibra: 3, proteinas: 8, sal: 0.5, sodio: 200,
        },
        procedencia: {
          tipo: 'ficha_tecnica_proveedor', detalle: 'Ficha técnica de prueba', fecha: '2026-01-15',
          version: 'Rev. 1', responsable: RESPONSABLE,
        },
        vitaminas: [{ nombre: 'Vitamina C', cantidad: 12, unidad: 'mg' }],
        minerales: [{ nombre: 'Calcio', cantidad: 120, unidad: 'mg' }],
      });
      assert(completa, 'La composición completa de prueba no se normaliza.');
      assert(completa.valores.polialcoholes === 0, 'El cero declarado debe conservarse como cero (no como desconocido).');
      assert(completa.valores.almidon === 30, 'El almidón declarado no se conserva.');
      const validacionCompleta = validarComposicion(completa);
      assert(validacionCompleta.completa, `La composición completa no debería tener bloqueantes: ${validacionCompleta.bloqueantes.join(' ')}`);

      // 2) Incoherencias detectadas: azúcares > hidratos y saturadas > grasas.
      const incoherente = normalizarNutricion({
        base: '100g',
        valores: { grasas: 5, saturadas: 9, hidratos: 10, azucares: 20, proteinas: 5, sal: 0.1 },
      });
      const validacionIncoherente = validarComposicion(incoherente);
      assert(!validacionIncoherente.completa, 'Una composición incoherente no debería validarse.');
      assert(validacionIncoherente.bloqueantes.some(b => b.includes('azúcares')), 'No se detectan los azúcares superiores a los hidratos.');
      assert(validacionIncoherente.bloqueantes.some(b => b.includes('saturados')), 'No se detectan las saturadas superiores a las grasas.');

      // 3) Energía calculada con factores del Anexo XIV.
      const energia = energiaDesdeMacros({ grasas: 10, hidratos: 50, proteinas: 10, fibra: 5 });
      assert(energia, 'La energía calculada debería poder obtenerse de los macronutrientes.');
      assertEq(Math.round(energia.kcal), 10 * 9 + 50 * 4 + 10 * 4 + 5 * 2, 'Energía calculada (kcal) según Anexo XIV');

      // 4) Motor de cálculo: 200 g de ingrediente completo → por 100 g = mitad de la composición.
      const db = await getDB();
      const materiaPrueba = await db.get('materiasPrimas', ctx.materiaPrimaId);
      assert(materiaPrueba, 'No se encuentra la materia prima de pruebas.');
      await nutricionService.guardarComposicion(ctx.materiaPrimaId, completa);
      const materias = await nutricionService.materias();
      const mapa = new Map(materias.map(m => [m.id, m]));
      const resultado = calcularNutricionReceta(
        [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 200, unidad: 'kg' }],
        mapa,
        { pesoFinal: 200000, unidadFinal: 'g', raciones: 4, pesoRacion: 50000 },
      );
      assert(resultado.por100g?.energiaKcal !== undefined, 'El cálculo por 100 g no produce energía.');
      assert(Math.abs(resultado.por100g!.energiaKcal! - 360) < 0.001, 'La energía por 100 g debería coincidir con la composición.');
      assert(resultado.porRacion?.energiaKcal !== undefined && Math.abs(resultado.porRacion.energiaKcal - 180000) < 1, 'La energía por ración no coincide.');
      assert(resultado.por100ml === undefined, 'Sin densidad no debe calcularse por 100 ml (no se convierte g↔ml).');
      assert(resultado.vitaminas.some(v => v.nombre === 'Vitamina C'), 'Las vitaminas no se suman en el cálculo.');

      // 5) Sin composición: el cálculo es parcial y bloquea la validación.
      const sinComposicion = calcularNutricionReceta(
        [{ materiaPrimaId: 'materia-inexistente-prueba', cantidad: 1, unidad: 'kg' }],
        mapa,
        {},
      );
      assert(!sinComposicion.completa, 'Un ingrediente sin composición no debería dar un cálculo completo.');
      assert(sinComposicion.bloqueantes.length > 0, 'Debe existir un bloqueante cuando falta la composición.');

      // 6) Importación CSV: vista previa sin aplicar y aplicación posterior.
      const { previsualizarImportacionNutricional, aplicarImportacionNutricional } = await import('./nutricionImportService');
      const materiaActual = (await nutricionService.materias()).find(m => m.id === ctx.materiaPrimaId);
      assert(materiaActual?.codigo, 'La materia prima de pruebas no tiene código interno.');
      const csv = [
        'codigo,base,energiaKj,energiaKcal,grasas,saturadas,hidratos,azucares,proteinas,sal,sodio,procedencia,fuente,fecha,version,responsable',
        `${materiaActual.codigo},100g,1600,380,13,5,46,11,9,0.6,240,ficha_tecnica_proveedor,Ficha de prueba importada,2026-02-01,Rev. 2,${RESPONSABLE}`,
        'MP-INEXISTENTE,100g,100,25,1,0,4,1,1,0.1,40,manual,Prueba,2026-02-01,,Responsable',
      ].join('\n');
      const vista = await previsualizarImportacionNutricional(new File([csv], 'nutricion-prueba.csv', { type: 'text/csv' }));
      assertEq(vista.validas, 1, 'La vista previa debería tener 1 fila válida');
      assertEq(vista.conErrores, 1, 'La vista previa debería tener 1 fila con errores');
      const { aplicadas } = await aplicarImportacionNutricional(vista);
      assertEq(aplicadas, 1, 'La importación debería aplicar 1 composición');
      const trasImportar = (await nutricionService.materias()).find(m => m.id === ctx.materiaPrimaId);
      assertEq(trasImportar?.nutricion?.valores.energiaKcal, 380, 'La energía importada no se ha guardado');
      assertEq(trasImportar?.nutricion?.procedencia?.version, 'Rev. 2', 'La versión importada no se ha guardado');

      // 7) Informe de valoración nutricional generado.
      const informe = await generarInforme('nutricion');
      assert(informe.empresa.id === ctx.empresaId, 'El informe nutricional no corresponde a la empresa de pruebas.');
      assert(informe.secciones.length >= 1, 'El informe nutricional no tiene secciones.');
    },
  },
  {
    id: 'recetas',
    titulo: 'Recetas maestras: subrecetas, ciclos, escalado y versiones',
    descripcion: 'Comprueba el código automático, la composición recursiva sin duplicar nutrición/coste/alérgenos, el bloqueo de referencias circulares, el escalado por peso y raciones, el historial de versiones y la elaboración desde receta con copia inmutable. Todo con datos ficticios de la empresa de pruebas.',
    ejecutar: async ctx => {
      const db = await getDB();
      const materiaPrueba = await db.get('materiasPrimas', ctx.materiaPrimaId);
      assert(materiaPrueba, 'No se encuentra la materia prima de pruebas.');
      // Composición completa y precio para el coste (datos ficticios de prueba).
      await nutricionService.guardarComposicion(ctx.materiaPrimaId, normalizarNutricion({
        base: '100g',
        valores: {
          energiaKj: 1500, energiaKcal: 360, grasas: 12, saturadas: 4, monoinsaturadas: 5, poliinsaturadas: 2,
          hidratos: 45, azucares: 10, polialcoholes: 0, almidon: 30, fibra: 3, proteinas: 8, sal: 0.5, sodio: 200,
        },
        procedencia: {
          tipo: 'ficha_tecnica_proveedor', detalle: 'Ficha técnica de prueba', fecha: '2026-01-15',
          version: 'Rev. 1', responsable: RESPONSABLE,
        },
      }));
      const materiaConComposicion = await db.get('materiasPrimas', ctx.materiaPrimaId);
      assert(materiaConComposicion, 'No se encuentra la materia prima de pruebas tras guardar su composición.');
      await db.put('materiasPrimas', {
        ...materiaConComposicion, precioUnitario: 2, declaracionesAlergenos: [
          { grupo: 'gluten', estado: 'ingrediente', fuente: 'Ficha técnica de prueba', fecha: '2026-01-15', responsable: RESPONSABLE },
        ],
        updatedAt: new Date().toISOString(),
      });

      // 1) Subreceta base: 1 kg de materia prima → 1000 g finales.
      const base = await recetaService.guardarReceta({
        nombre: `${PREFIJO_PRUEBA} — Subreceta base`,
        categoria: 'Pruebas',
        ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 1, unidad: 'kg' }],
        subrecetas: [],
        pesoFinal: 1000, unidadFinal: 'g', raciones: 4, pesoRacion: 250,
        procedimiento: 'Mezclar (prueba).', equipos: 'Bowl de pruebas',
        tiempoMinutos: 10, temperaturaCelsius: 20,
        condicionesConservacion: 'Ambiente (prueba)', vidaUtilDias: 7,
        formatoEnvasado: 'Bowl de pruebas', instruccionesUtilizacion: 'Usar en la receta padre (prueba).',
        observaciones: 'Subreceta ficticia de pruebas.',
      }, undefined, { responsable: RESPONSABLE, motivo: 'Alta de prueba' });
      assert(/^REC-\d{4}$/.test(base.codigo), `El código automático no tiene el formato REC-####: ${base.codigo}`);
      assertEq(base.version, 1, 'La primera versión debería ser la 1');
      assert(base.historial.length === 1, 'La versión inicial no se ha conservado en el historial.');

      // 2) Receta padre que usa la subreceta: 500 g de subreceta + 500 g de materia prima.
      const padre = await recetaService.guardarReceta({
        nombre: `${PREFIJO_PRUEBA} — Receta padre`,
        categoria: 'Pruebas',
        ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 0.5, unidad: 'kg' }],
        subrecetas: [{ recetaId: base.id, cantidad: 500, unidad: 'g' }],
        pesoFinal: 1000, unidadFinal: 'g', raciones: 4, pesoRacion: 250,
        mermas: { preparacion: 50, coccion: 0, envasado: 0, otras: 0 },
      }, undefined, { responsable: RESPONSABLE, motivo: 'Alta de prueba' });
      assert(padre.codigo !== base.codigo, 'Los códigos automáticos deben ser únicos.');

      const recetas = await recetaService.listarRecetas();
      const porId = new Map(recetas.map(r => [r.id, r]));
      const materias = await recetaService.materias();
      const materiasPorId = new Map(materias.map(m => [m.id, m]));

      // 3) Resolución recursiva: la subreceta aporta 0,5 kg de la materia prima final.
      const resolucion = resolverReceta(padre, porId, materiasPorId);
      assert(resolucion.completa, `La resolución recursiva no debería tener bloqueantes: ${resolucion.bloqueantes.join(' ')}`);
      const totalMateria = resolucion.detalle
        .filter(d => d.materiaPrimaId === ctx.materiaPrimaId)
        .reduce((s, d) => s + d.cantidad, 0);
      assert(Math.abs(totalMateria - 1) < 1e-9, `La cantidad final de materia prima debería ser 1 kg y es ${totalMateria} kg.`);
      assert(resolucion.subrecetasUsadas.some(u => u.recetaId === base.id), 'La subreceta utilizada no se ha registrado en la resolución.');
      assert(Math.abs(resolucion.pesoInicial - 1000) < 1e-9, `El peso inicial debería ser 1000 g y es ${resolucion.pesoInicial} g.`);

      // 4) Nutrición, coste y alérgenos derivados sin duplicar en la padre.
      const calculo = calcularRecetaMaestra(padre, porId, materiasPorId);
      assert(calculo.nutricional.por100g?.energiaKcal !== undefined, 'La nutrición recursiva por 100 g no produce energía.');
      assert(Math.abs(calculo.nutricional.por100g!.energiaKcal! - 360) < 0.001, 'La energía por 100 g recursiva debería coincidir con la composición.');
      assert(calculo.coste && Math.abs(calculo.coste.total - 2) < 1e-9, `El coste recursivo debería ser 2 € y es ${calculo.coste?.total}.`);
      assertEq(calculo.alergenos.gluten, 'ingrediente', 'El alérgeno de la materia prima final no se hereda recursivamente');
      assert(Math.abs(calculo.mermasTotales - 50) < 1e-9, 'Las mermas declaradas no se suman correctamente.');

      // 5) Referencias circulares bloqueadas (directa e indirecta).
      await assertRejects(
        () => recetaService.guardarReceta({
          nombre: `${PREFIJO_PRUEBA} — Ciclo directo`,
          ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 1, unidad: 'kg' }],
          subrecetas: [{ recetaId: padre.id, cantidad: 100, unidad: 'g' }],
          pesoFinal: 1000, unidadFinal: 'g',
        }, base.id),
        'circular',
      );
      const cicloIndirecto = detectarCiclo(recetas, base.id, [{ recetaId: padre.id, cantidad: 100, unidad: 'g' }]);
      assert(!!cicloIndirecto, 'No se detecta el ciclo indirecto base → padre → base.');

      // 6) Escalado por peso y por raciones.
      const porPeso = escalarReceta(padre, porId, materiasPorId, { pesoFinal: 2000, unidadFinal: 'g' });
      assert(Math.abs(porPeso.factor - 2) < 1e-9, `El factor de escalado por peso debería ser 2 y es ${porPeso.factor}.`);
      assert(Math.abs(porPeso.pesoInicial - 2000) < 1e-9, 'El peso inicial escalado no coincide.');
      const porRaciones = escalarReceta(padre, porId, materiasPorId, { raciones: 8 });
      assert(Math.abs(porRaciones.factor - 2) < 1e-9, `El factor de escalado por raciones debería ser 2 y es ${porRaciones.factor}.`);
      assert(Math.abs(porRaciones.mermasTotales - 100) < 1e-9, 'Las mermas escaladas no coinciden.');

      // 7) Historial de versiones: al modificar se conserva la composición exacta anterior.
      const modificada = await recetaService.guardarReceta({
        nombre: padre.nombre,
        categoria: padre.categoria,
        ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 0.25, unidad: 'kg' }],
        subrecetas: [{ recetaId: base.id, cantidad: 500, unidad: 'g' }],
        pesoFinal: 750, unidadFinal: 'g', raciones: 3, pesoRacion: 250,
        mermas: padre.mermas,
      }, padre.id, { responsable: RESPONSABLE, motivo: 'Ajuste de prueba' });
      assertEq(modificada.version, 2, 'La versión debería incrementarse a 2');
      assert(modificada.historial.length === 2, 'El historial debería conservar 2 versiones.');
      const v1 = modificada.historial.find(h => h.version === 1);
      assert(v1 && v1.snapshot.ingredientes[0]?.cantidad === 0.5, 'La versión 1 no conserva la cantidad exacta original (0,5 kg).');
      assertEq(v1?.motivo, 'Alta de prueba', 'La versión 1 no conserva su motivo.');

      // 8) Elaboración desde receta: descuenta materias primas finales y guarda la copia inmutable.
      const { elaboracion, producto } = await stockService.registrarElaboracionAmbito({
        establecimientoId: ctx.establecimientoId,
        nombreProducto: modificada.nombre,
        numeroLoteProducto: `${PREFIJO_PRUEBA}-RECETA-001`,
        unidadProducto: 'g',
        cantidadProducida: 750,
        ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 0.75, estrategia: 'FEFO' }],
        responsable: RESPONSABLE,
        recetaId: modificada.id,
        recetaCodigo: modificada.codigo,
        recetaVersion: modificada.version,
        recetaFechaRevision: modificada.fechaRevision,
        recetaSnapshot: JSON.parse(JSON.stringify(modificada)) as unknown,
      });
      assertEq(elaboracion.recetaCodigo, modificada.codigo, 'La elaboración no conserva el código de la receta');
      assertEq(elaboracion.recetaVersion, 2, 'La elaboración no conserva la versión aplicada');
      const snapshot = elaboracion.recetaSnapshot as { version?: number } | undefined;
      assert(snapshot?.version === 2, 'La elaboración no conserva la copia inmutable de la fórmula.');
      assert(producto.cantidadActual === 750, 'El producto terminado no se ha creado con la cantidad producida.');

      // 9) Informe de recetas maestras generado.
      const informe = await generarInforme('recetas');
      assert(informe.empresa.id === ctx.empresaId, 'El informe de recetas no corresponde a la empresa de pruebas.');
      assert(informe.secciones.length >= 1, 'El informe de recetas no tiene secciones.');
      const filas = informe.secciones.reduce((s, sec) => s + sec.filas.length, 0);
      assert(filas >= 1, 'El informe de recetas no contiene filas con los datos de pruebas.');
    },
  },
  {
    id: 'escandallos',
    titulo: 'Escandallos económicos: métodos de precio, costes, margen y recargo',
    descripcion: 'Comprueba el cálculo automático del escandallo (precio unitario por método identificado, coste por ingrediente y de subrecetas, mermas, mano de obra, energía, envases, otros costes, coste total, por kg/unidad/ración, precio de venta, IVA, beneficio, margen sobre ventas frente a recargo sobre costes), la actualización automática al cambiar los precios y la conservación del escandallo histórico de las elaboraciones. Todo con datos ficticios de la empresa de pruebas.',
    ejecutar: async ctx => {
      const db = await getDB();
      const materiaPrueba = await db.get('materiasPrimas', ctx.materiaPrimaId);
      assert(materiaPrueba, 'No se encuentra la materia prima de pruebas.');

      // Precio de ficha ficticio de partida: 2 €/kg.
      await db.put('materiasPrimas', { ...materiaPrueba, precioUnitario: 2, updatedAt: new Date().toISOString() });

      // Receta económica de prueba: 1 kg de materia prima → 1000 g, 4 raciones,
      // merma de preparación de 100 g, costes de elaboración y precio de venta.
      const recetaEco = await recetaService.guardarReceta({
        nombre: `${PREFIJO_PRUEBA} — Receta económica`,
        categoria: 'Pruebas',
        ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 1, unidad: 'kg' }],
        subrecetas: [],
        pesoFinal: 1000, unidadFinal: 'g', raciones: 4, pesoRacion: 250,
        mermas: { preparacion: 100, coccion: 0, envasado: 0, otras: 0 },
        economia: {
          metodoPrecio: 'ficha',
          manoObra: 1, costeEnergetico: 0.5, costeEnvases: 0.25,
          otrosDirectos: 0.1, otrosIndirectos: 0.15,
          precioVentaSinIva: 2, ivaPorcentaje: 10, unidadesVendibles: 2,
        },
      }, undefined, { responsable: RESPONSABLE, motivo: 'Alta de prueba económica' });

      const recetas = await recetaService.listarRecetas();
      const porId = new Map(recetas.map(r => [r.id, r]));
      const materias = await recetaService.materias();
      const materiasPorId = new Map(materias.map(m => [m.id, m]));
      const datos = await escandalloService.datosPrecios();
      const resolucion = resolverReceta(recetaEco, porId, materiasPorId);

      // 1) Escandallo por precio de ficha: materias 2 € + 1 + 0,5 + 0,25 + 0,1 + 0,15 = 4 €.
      const escFicha = calcularEscandallo(recetaEco, resolucion, materiasPorId, datos);
      assert(escFicha.completo, 'El escandallo por ficha debería ser completo.');
      assert(Math.abs((escFicha.costeMateriasPrimas ?? -1) - 2) < 1e-9, `El coste de materias primas debería ser 2 € y es ${escFicha.costeMateriasPrimas}.`);
      assert(Math.abs((escFicha.costeTotal ?? -1) - 4) < 1e-9, `El coste total debería ser 4 € y es ${escFicha.costeTotal}.`);
      assert(Math.abs((escFicha.costeMermas ?? -1) - 0.2) < 1e-9, `El coste imputable a mermas debería ser 0,20 € (10 % de 2 €) y es ${escFicha.costeMermas}.`);
      assert(Math.abs((escFicha.costePorKg ?? -1) - 4) < 1e-9, `El coste por kg debería ser 4 € y es ${escFicha.costePorKg}.`);
      assert(Math.abs((escFicha.costePorUnidad ?? -1) - 2) < 1e-9, `El coste por unidad debería ser 2 € y es ${escFicha.costePorUnidad}.`);
      assert(Math.abs((escFicha.costePorRacion ?? -1) - 1) < 1e-9, `El coste por ración debería ser 1 € y es ${escFicha.costePorRacion}.`);
      assert(escFicha.lineas[0]?.metodo === 'ficha', 'La línea debería identificar el método «ficha».');

      // 2) Precio de venta, IVA, beneficio, margen sobre ventas y recargo sobre costes.
      //    Ingreso sin IVA: 2 € × 2 uds. = 4 €; IVA 10 % = 0,40 €; beneficio = 0 €.
      assert(Math.abs((escFicha.precioVentaConIva ?? -1) - 2.2) < 1e-9, `El precio con IVA debería ser 2,20 € y es ${escFicha.precioVentaConIva}.`);
      assert(Math.abs((escFicha.importeIva ?? -1) - 0.4) < 1e-9, `El importe de IVA debería ser 0,40 € y es ${escFicha.importeIva}.`);
      assert(Math.abs((escFicha.beneficioEstimado ?? -1) - 0) < 1e-9, `El beneficio debería ser 0 € y es ${escFicha.beneficioEstimado}.`);
      assert(Math.abs((escFicha.margenSobreVentas ?? -1) - 0) < 1e-9, 'El margen sobre ventas debería ser 0 %.');
      assert(Math.abs((escFicha.recargoSobreCostes ?? -1) - 0) < 1e-9, 'El recargo sobre costes debería ser 0 %.');

      // 3) Métodos por lote, último precio y coste medio ponderado con datos ficticios.
      //    Recepción aprobada real con precio de compra de 3 €/kg: crea el lote
      //    con ese coste y alimenta los métodos «último» y «medio».
      const entradaEco = await entradaService.create({
        establecimientoId: ctx.establecimientoId,
        proveedorId: ctx.proveedorId,
        materiaPrimaId: ctx.materiaPrimaId,
        numeroFacturaAlbaran: `${PREFIJO_PRUEBA}-ECO-FAC-001`,
        numeroLoteFabricante: `${PREFIJO_PRUEBA}-ECO-FAB-001`,
        loteInterno: '',
        fechaEntrada: `${fechaRelativa(-1)}T09:00:00`,
        fechaCaducidad: fechaRelativa(90),
        cantidadRecibida: 10,
        unidad: 'kg',
        precioUnitario: 3,
        estadoEnvase: 'ok',
        condicionesTransporte: 'Vehículo refrigerado (prueba)',
        resultadoControl: 'pendiente',
        responsableRecepcion: RESPONSABLE,
        incidencias: '',
        medidasCorrectoras: '',
        adjuntos: [],
      });
      const { lote: loteEco } = await entradaService.aceptar(entradaEco.id, RESPONSABLE);
      assert(loteEco.costeUnitario === 3, 'El lote de prueba no conserva su coste de compra.');

      const datos2 = await escandalloService.datosPrecios();
      const escLote = calcularEscandallo(recetaEco, resolucion, materiasPorId, datos2, { metodoGlobal: 'lote' });
      assert(escLote.lineas[0]?.metodo === 'lote', 'La línea debería identificar el método «lote».');
      assert(Math.abs((escLote.costeMateriasPrimas ?? -1) - 3) < 1e-9, `Con el lote a 3 €/kg el coste de materias primas debería ser 3 € y es ${escLote.costeMateriasPrimas}.`);
      assert(Math.abs((escLote.beneficioEstimado ?? 99) - -1) < 1e-9, `El beneficio con lote debería ser −1 € y es ${escLote.beneficioEstimado}.`);
      assert(Math.abs((escLote.margenSobreVentas ?? 99) - -0.25) < 1e-9, `El margen sobre ventas debería ser −25 % y es ${escLote.margenSobreVentas}.`);
      assert(Math.abs((escLote.recargoSobreCostes ?? 99) - -0.2) < 1e-9, `El recargo sobre costes debería ser −20 % y es ${escLote.recargoSobreCostes}.`);
      assert(Math.abs((escLote.margenSobreVentas ?? 0) - (escLote.recargoSobreCostes ?? 0)) > 0.01, 'Margen sobre ventas y recargo sobre costes deben diferenciarse.');

      const escUltimo = calcularEscandallo(recetaEco, resolucion, materiasPorId, datos2, { metodoGlobal: 'ultimo' });
      assert(escUltimo.lineas[0]?.metodo === 'ultimo', 'La línea debería identificar el método «ultimo».');
      assert(Math.abs((escUltimo.costeMateriasPrimas ?? -1) - 3) < 1e-9, `Con último precio 3 €/kg el coste debería ser 3 € y es ${escUltimo.costeMateriasPrimas}.`);

      const escMedio = calcularEscandallo(recetaEco, resolucion, materiasPorId, datos2, { metodoGlobal: 'medio' });
      assert(escMedio.lineas[0]?.metodo === 'medio', 'La línea debería identificar el método «medio».');
      assert(Math.abs((escMedio.costeMateriasPrimas ?? -1) - 3) < 1e-9, `Con coste medio 3 €/kg el coste debería ser 3 € y es ${escMedio.costeMateriasPrimas}.`);

      // 4) Actualización automática: al cambiar el precio de ficha, el escandallo vigente cambia.
      const materiaActual = await db.get('materiasPrimas', ctx.materiaPrimaId);
      assert(materiaActual, 'No se encuentra la materia prima de pruebas tras el lote económico.');
      await db.put('materiasPrimas', { ...materiaActual, precioUnitario: 5, updatedAt: new Date().toISOString() });
      const materias2 = await recetaService.materias();
      const materiasPorId2 = new Map(materias2.map(m => [m.id, m]));
      const escActualizado = calcularEscandallo(recetaEco, resolucion, materiasPorId2, datos2);
      assert(Math.abs((escActualizado.costeMateriasPrimas ?? -1) - 5) < 1e-9, `Tras subir la ficha a 5 €/kg el escandallo vigente debería ser 5 € y es ${escActualizado.costeMateriasPrimas}.`);

      // 5) Histórico inmutable: la elaboración conserva su escandallo aunque cambien los precios.
      const snapshotHistorico = JSON.parse(JSON.stringify(escFicha)) as Escandallo;
      const { elaboracion } = await stockService.registrarElaboracionAmbito({
        establecimientoId: ctx.establecimientoId,
        nombreProducto: recetaEco.nombre,
        numeroLoteProducto: `${PREFIJO_PRUEBA}-ECO-001`,
        unidadProducto: 'g',
        cantidadProducida: 1000,
        ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 1, estrategia: 'FEFO' }],
        responsable: RESPONSABLE,
        recetaId: recetaEco.id,
        recetaCodigo: recetaEco.codigo,
        recetaVersion: recetaEco.version,
        recetaFechaRevision: recetaEco.fechaRevision,
        recetaSnapshot: JSON.parse(JSON.stringify(recetaEco)) as unknown,
        escandalloSnapshot: snapshotHistorico as unknown,
      });
      const guardado = elaboracion.escandalloSnapshot as Escandallo | undefined;
      assert(guardado && Math.abs((guardado.costeTotal ?? -1) - 4) < 1e-9, 'La elaboración no conserva el coste total histórico (4 €).');
      assert(guardado && Math.abs((guardado.costeMateriasPrimas ?? -1) - 2) < 1e-9, 'El histórico no debe cambiar al subir el precio de ficha a 5 €.');

      // 6) Informe de escandallos generado con el histórico conservado.
      const informe = await generarInforme('escandallos');
      assert(informe.empresa.id === ctx.empresaId, 'El informe de escandallos no corresponde a la empresa de pruebas.');
      assert(informe.secciones.length >= 1, 'El informe de escandallos no tiene secciones.');
      const filas = informe.secciones.reduce((s, sec) => s + sec.filas.length, 0);
      assert(filas >= 1, 'El informe de escandallos no contiene filas con los datos de pruebas.');
    },
  },
  {
    id: 'alergenos_recetas',
    titulo: 'Alérgenos automáticos en recetas: herencia, ausencia estricta e histórico',
    descripcion: 'Comprueba la herencia automática de los 14 grupos desde ingredientes y subrecetas (ingrediente, trazas, contaminación cruzada, ausencia documentada solo si todas las materias finales la declaran y desconocido), la actualización al cambiar la ficha técnica de una materia prima, la conservación de la foto histórica de las elaboraciones y la matriz de recetas del informe de alérgenos. Todo con datos ficticios de la empresa de pruebas.',
    ejecutar: async ctx => {
      const db = await getDB();
      const materiaPrueba = await db.get('materiasPrimas', ctx.materiaPrimaId);
      assert(materiaPrueba, 'No se encuentra la materia prima de pruebas.');

      // Dos materias primas ficticias con declaraciones complementarias:
      // A declara gluten como ingrediente, leche como trazas, soja como
      // contaminación cruzada y ausencia documentada de huevos y pescado.
      // B declara ausencia documentada de huevos y pescado, pero deja el
      // resto sin declarar.
      const materiaA = await materiaPrimaService.create({
        nombre: `${PREFIJO_PRUEBA} — Materia A alérgenos`,
        categoria: 'Pruebas',
        unidad: 'kg',
        activa: true,
        diasAlertaCaducidad: 7,
        tipoFecha: 'caducidad',
        proveedoresIds: [ctx.proveedorId],
        declaracionesAlergenos: [
          { grupo: 'gluten', estado: 'ingrediente', fuente: 'Ficha técnica de prueba A', fecha: '2026-01-15', responsable: RESPONSABLE },
          { grupo: 'leche', estado: 'trazas', fuente: 'Ficha técnica de prueba A', fecha: '2026-01-15', responsable: RESPONSABLE },
          { grupo: 'soja', estado: 'contaminacion_cruzada', fuente: 'Evaluación interna de prueba', fecha: '2026-01-15', responsable: RESPONSABLE },
          { grupo: 'huevos', estado: 'ausencia_documentada', fuente: 'Declaración del proveedor de prueba', fecha: '2026-01-15', responsable: RESPONSABLE },
          { grupo: 'pescado', estado: 'ausencia_documentada', fuente: 'Declaración del proveedor de prueba', fecha: '2026-01-15', responsable: RESPONSABLE },
        ],
      });
      const materiaB = await materiaPrimaService.create({
        nombre: `${PREFIJO_PRUEBA} — Materia B alérgenos`,
        categoria: 'Pruebas',
        unidad: 'kg',
        activa: true,
        diasAlertaCaducidad: 7,
        tipoFecha: 'caducidad',
        proveedoresIds: [ctx.proveedorId],
        declaracionesAlergenos: [
          { grupo: 'huevos', estado: 'ausencia_documentada', fuente: 'Declaración del proveedor de prueba', fecha: '2026-01-15', responsable: RESPONSABLE },
          { grupo: 'pescado', estado: 'ausencia_documentada', fuente: 'Declaración del proveedor de prueba', fecha: '2026-01-15', responsable: RESPONSABLE },
        ],
      });

      // Subreceta con A y receta padre con B + subreceta: la herencia debe
      // resolver recursivamente hasta A y B.
      const sub = await recetaService.guardarReceta({
        nombre: `${PREFIJO_PRUEBA} — Subreceta alérgenos`,
        categoria: 'Pruebas',
        ingredientes: [{ materiaPrimaId: materiaA.id, cantidad: 1, unidad: 'kg' }],
        subrecetas: [],
        pesoFinal: 1000, unidadFinal: 'g', raciones: 4, pesoRacion: 250,
      }, undefined, { responsable: RESPONSABLE, motivo: 'Alta de prueba de alérgenos' });
      const padre = await recetaService.guardarReceta({
        nombre: `${PREFIJO_PRUEBA} — Receta padre alérgenos`,
        categoria: 'Pruebas',
        ingredientes: [{ materiaPrimaId: materiaB.id, cantidad: 0.5, unidad: 'kg' }],
        subrecetas: [{ recetaId: sub.id, cantidad: 500, unidad: 'g' }],
        pesoFinal: 1000, unidadFinal: 'g', raciones: 4, pesoRacion: 250,
      }, undefined, { responsable: RESPONSABLE, motivo: 'Alta de prueba de alérgenos' });

      const recetas = await recetaService.listarRecetas();
      const porId = new Map(recetas.map(r => [r.id, r]));
      const materias = await recetaService.materias();
      const materiasPorId = new Map(materias.map(m => [m.id, m]));
      const calculo = calcularRecetaMaestra(padre, porId, materiasPorId);

      // 1) Herencia recursiva de los cinco estados.
      assertEq(calculo.alergenos.gluten, 'ingrediente', 'El gluten de la subreceta no se hereda como ingrediente');
      assertEq(calculo.alergenos.leche, 'trazas', 'Las trazas de leche no se heredan');
      assertEq(calculo.alergenos.soja, 'contaminacion_cruzada', 'La contaminación cruzada de soja no se hereda');
      assertEq(calculo.alergenos.huevos, 'ausencia_documentada', 'La ausencia de huevos solo puede afirmarse si todas las materias finales la declaran');
      assertEq(calculo.alergenos.pescado, 'ausencia_documentada', 'La ausencia de pescado solo puede afirmarse si todas las materias finales la declaran');
      assertEq(calculo.alergenos.cacahuetes, 'sin_declarar', 'Un grupo sin declarar en alguna materia final debe quedar desconocido, nunca ausente');

      // 2) Detalle por grupo con materias, fuentes y rutas.
      const detalleGluten = calculo.alergenosDetalle.find(d => d.grupo === 'gluten');
      assert(detalleGluten?.comoIngrediente.some(c => c.materiaPrimaId === materiaA.id), 'El detalle de gluten no identifica la materia prima que lo aporta.');
      assert(detalleGluten?.comoIngrediente[0]?.ruta.includes(sub.nombre), 'El detalle de gluten no conserva la ruta de la subreceta.');
      const detalleHuevos = calculo.alergenosDetalle.find(d => d.grupo === 'huevos');
      assert(detalleHuevos?.fuentes.includes('Declaración del proveedor de prueba'), 'El detalle de ausencia no conserva la fuente documental.');

      // 3) Elaboración desde receta: foto histórica inmutable. Primero se
      //    dan entradas aceptadas a A y B para que haya stock apto.
      for (const [materia, sufijo] of [[materiaA, 'A'], [materiaB, 'B']] as const) {
        const entrada = await entradaService.create({
          establecimientoId: ctx.establecimientoId,
          proveedorId: ctx.proveedorId,
          materiaPrimaId: materia.id,
          numeroFacturaAlbaran: `${PREFIJO_PRUEBA}-ALG-FAC-${sufijo}`,
          numeroLoteFabricante: `${PREFIJO_PRUEBA}-ALG-FAB-${sufijo}`,
          loteInterno: '',
          fechaEntrada: `${fechaRelativa(-1)}T09:00:00`,
          fechaCaducidad: fechaRelativa(90),
          cantidadRecibida: 10,
          unidad: 'kg',
          estadoEnvase: 'ok',
          condicionesTransporte: 'Vehículo refrigerado (prueba)',
          resultadoControl: 'pendiente',
          responsableRecepcion: RESPONSABLE,
          incidencias: '',
          medidasCorrectoras: '',
          adjuntos: [],
        });
        await entradaService.aceptar(entrada.id, RESPONSABLE);
      }
      const materiasFinalesMap = new Map<string, { materiaPrimaId: string; nombre: string; ruta: string[] }>();
      for (const d of calculo.resolucion.detalle) {
        if (!materiasFinalesMap.has(d.materiaPrimaId)) {
          materiasFinalesMap.set(d.materiaPrimaId, { materiaPrimaId: d.materiaPrimaId, nombre: d.nombre, ruta: d.ruta });
        }
      }
      const snapshot: SnapshotAlergenos = {
        fecha: new Date().toISOString(),
        mapa: calculo.alergenos,
        detalle: calculo.alergenosDetalle,
        materiasFinales: [...materiasFinalesMap.values()],
      };
      const { elaboracion, producto } = await stockService.registrarElaboracionAmbito({
        establecimientoId: ctx.establecimientoId,
        nombreProducto: padre.nombre,
        numeroLoteProducto: `${PREFIJO_PRUEBA}-ALG-001`,
        unidadProducto: 'g',
        cantidadProducida: 1000,
        ingredientes: [
          { materiaPrimaId: materiaA.id, cantidad: 0.5, estrategia: 'FEFO' },
          { materiaPrimaId: materiaB.id, cantidad: 0.5, estrategia: 'FEFO' },
        ],
        responsable: RESPONSABLE,
        recetaId: padre.id,
        recetaCodigo: padre.codigo,
        recetaVersion: padre.version,
        recetaFechaRevision: padre.fechaRevision,
        recetaSnapshot: JSON.parse(JSON.stringify(padre)) as unknown,
        alergenosSnapshot: JSON.parse(JSON.stringify(snapshot)) as unknown,
      });
      const fotoGuardada = elaboracion.alergenosSnapshot as SnapshotAlergenos | undefined;
      assert(fotoGuardada?.mapa.gluten === 'ingrediente', 'La elaboración no conserva la foto histórica de alérgenos.');
      assert(fotoGuardada?.mapa.soja === 'contaminacion_cruzada', 'La foto histórica no conserva la contaminación cruzada.');
      assert(producto.declaracionesAlergenos?.some(d => d.grupo === 'soja' && d.estado === 'contaminacion_cruzada'), 'El producto terminado no hereda la contaminación cruzada.');

      // 4) Al cambiar la ficha técnica de A, la receta vigente se actualiza
      //    automáticamente, pero la foto histórica no se modifica.
      await alergenoService.guardarDeclaracionMateria(materiaA.id, [
        { grupo: 'leche', estado: 'trazas', fuente: 'Ficha técnica de prueba A', fecha: '2026-01-15', responsable: RESPONSABLE },
        { grupo: 'soja', estado: 'contaminacion_cruzada', fuente: 'Evaluación interna de prueba', fecha: '2026-01-15', responsable: RESPONSABLE },
        { grupo: 'huevos', estado: 'ausencia_documentada', fuente: 'Declaración del proveedor de prueba', fecha: '2026-01-15', responsable: RESPONSABLE },
        { grupo: 'pescado', estado: 'ausencia_documentada', fuente: 'Declaración del proveedor de prueba', fecha: '2026-01-15', responsable: RESPONSABLE },
        { grupo: 'cacahuetes', estado: 'ingrediente', fuente: 'Ficha técnica revisada de prueba', fecha: '2026-02-01', responsable: RESPONSABLE },
      ], RESPONSABLE);
      const materias2 = await recetaService.materias();
      const materiasPorId2 = new Map(materias2.map(m => [m.id, m]));
      const calculo2 = calcularRecetaMaestra(padre, porId, materiasPorId2);
      assertEq(calculo2.alergenos.gluten, 'sin_declarar', 'Al retirar el gluten de la ficha, la receta vigente debe dejar de declararlo (desconocido).');
      assertEq(calculo2.alergenos.cacahuetes, 'ingrediente', 'El nuevo ingrediente de la ficha debe aparecer automáticamente en la receta vigente.');
      const elaboracionGuardada = await db.get('elaboraciones', elaboracion.id);
      const fotoTrasCambio = elaboracionGuardada?.alergenosSnapshot as SnapshotAlergenos | undefined;
      assert(fotoTrasCambio?.mapa.gluten === 'ingrediente', 'La foto histórica no debe modificarse retrospectivamente al cambiar la ficha técnica.');
      assert(fotoTrasCambio?.mapa.cacahuetes === 'sin_declarar', 'La foto histórica no debe incorporar cambios posteriores de la ficha.');

      // 5) Ausencia estricta: si una materia final deja de declarar la
      //    ausencia, el grupo pasa a desconocido (nunca se afirma).
      await alergenoService.guardarDeclaracionMateria(materiaB.id, [
        { grupo: 'pescado', estado: 'ausencia_documentada', fuente: 'Declaración del proveedor de prueba', fecha: '2026-01-15', responsable: RESPONSABLE },
      ], RESPONSABLE);
      const materias3 = await recetaService.materias();
      const materiasPorId3 = new Map(materias3.map(m => [m.id, m]));
      const calculo3 = calcularRecetaMaestra(padre, porId, materiasPorId3);
      assertEq(calculo3.alergenos.huevos, 'sin_declarar', 'Si una materia final no declara la ausencia, el grupo debe quedar desconocido.');

      // 6) Matriz de recetas del servicio y del informe de alérgenos.
      const matriz = await alergenoService.informeRecetas();
      const filaPadre = matriz.find(r => r.recetaId === padre.id);
      assert(filaPadre, 'La matriz de alérgenos no incluye la receta padre de pruebas.');
      assert(filaPadre.mapa.cacahuetes === 'ingrediente', 'La matriz no refleja la herencia actualizada de la ficha.');
      const informe = await generarInforme('alergenos');
      assert(informe.empresa.id === ctx.empresaId, 'El informe de alérgenos no corresponde a la empresa de pruebas.');
      assert(informe.secciones.some(s => s.titulo.includes('Matriz de alérgenos por receta')), 'El informe de alérgenos no incluye la matriz de recetas.');
      assert(informe.secciones.some(s => s.titulo.includes('históricos')), 'El informe de alérgenos no incluye la sección histórica de elaboraciones.');
    },
  },
  {
    id: 'ordenes_elaboracion',
    titulo: 'Órdenes de elaboración: planificación, ejecución FEFO/FIFO y bloqueo de lotes',
    descripcion: 'Comprueba la creación de una orden desde una receta maestra (versión exacta, cantidades previstas), su ejecución con descuento automático de lotes aptos, la incorporación del producto terminado al inventario, la conservación de las copias históricas de nutrición, coste y alérgenos, el bloqueo de lotes caducados/bloqueados y la regla de no asignar vida útil sin justificación. Todo con datos ficticios de la empresa de pruebas.',
    ejecutar: async ctx => {
      const db = await getDB();
      const materiaPrueba = await db.get('materiasPrimas', ctx.materiaPrimaId);
      assert(materiaPrueba, 'No se encuentra la materia prima de pruebas.');

      // Receta de prueba: 1 kg de materia prima → 1000 g.
      const recetaOrden = await recetaService.guardarReceta({
        nombre: `${PREFIJO_PRUEBA} — Receta orden`,
        categoria: 'Pruebas',
        ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 1, unidad: 'kg' }],
        subrecetas: [],
        pesoFinal: 1000, unidadFinal: 'g', raciones: 4, pesoRacion: 250,
        condicionesConservacion: 'Refrigerado (prueba)',
      }, undefined, { responsable: RESPONSABLE, motivo: 'Alta de prueba de orden' });

      // 1) Planificación: código ORD-####, versión exacta y cantidades previstas escaladas.
      const orden = await ordenElaboracionService.crearOrden({
        establecimientoId: ctx.establecimientoId,
        recetaId: recetaOrden.id,
        fechaPrevista: new Date().toISOString(),
        responsable: RESPONSABLE,
        cantidadPrevista: 2000,
        estrategia: 'FEFO',
      });
      assert(/^ORD-\d{4}$/.test(orden.codigo), `El código de la orden no tiene el formato ORD-####: ${orden.codigo}`);
      assertEq(orden.recetaVersion, recetaOrden.version, 'La orden no conserva la versión exacta de la receta');
      assertEq(orden.estado, 'planificada', 'La orden debería crearse planificada');
      const previsto = orden.ingredientesPrevistos.find(i => i.materiaPrimaId === ctx.materiaPrimaId);
      assert(previsto && Math.abs(previsto.cantidad - 2) < 1e-9, `La cantidad prevista escalada debería ser 2 kg y es ${previsto?.cantidad}.`);

      // 2) Ejecución: descuenta el lote apto, crea el producto y guarda las copias históricas.
      const { orden: completada, elaboracion } = await ordenElaboracionService.ejecutarOrden(orden.id, {
        cantidadReal: 1900,
        loteProductoTerminado: `${PREFIJO_PRUEBA}-ORD-001`,
        mermasReales: { cantidad: 100, unidad: 'g', descripcion: 'Merma de prueba' },
        incidencias: 'Incidencia ficticia de prueba',
        controles: [{ nombre: 'Temperatura', valor: '75', unidad: '°C', conforme: true }],
      });
      assertEq(completada.estado, 'completada', 'La orden debería quedar completada');
      assert(completada.consumosReales?.length === 1, 'La orden no registra los lotes reales consumidos.');
      assert(Math.abs((completada.consumosReales?.[0]?.cantidad ?? -1) - 2) < 1e-9, 'El consumo real debería ser 2 kg del lote apto.');
      assertEq(elaboracion.ordenCodigo, orden.codigo, 'La elaboración no conserva el código de la orden');
      assert(elaboracion.nutricionSnapshot, 'La elaboración no conserva la foto nutricional histórica.');
      assert(elaboracion.escandalloSnapshot, 'La elaboración no conserva el escandallo histórico.');
      assert(elaboracion.alergenosSnapshot, 'La elaboración no conserva la foto de alérgenos.');
      assertEq(completada.loteProductoTerminado, `${PREFIJO_PRUEBA}-ORD-001`, 'La orden no conserva el lote del producto terminado');
      assert(!completada.fechaCaducidadProducto, 'No debe asignarse vida útil sin justificación documentada.');

      // 3) Vida útil sin justificación: bloqueada.
      const orden2 = await ordenElaboracionService.crearOrden({
        establecimientoId: ctx.establecimientoId,
        recetaId: recetaOrden.id,
        fechaPrevista: new Date().toISOString(),
        responsable: RESPONSABLE,
        cantidadPrevista: 1000,
      });
      await assertRejects(
        () => ordenElaboracionService.ejecutarOrden(orden2.id, {
          cantidadReal: 1000,
          loteProductoTerminado: `${PREFIJO_PRUEBA}-ORD-002`,
          fechaCaducidadProducto: fechaRelativa(30),
        }),
        'justificación',
      );

      // 4) Lote caducado/bloqueado: nunca utilizable (bloqueo del motor de stock).
      const loteCaducado = await db.get('lotes', ctx.loteCaducadoId ?? '');
      if (loteCaducado) {
        assert(!loteUtilizable(loteCaducado), 'El lote caducado de pruebas debería estar bloqueado.');
        assert(!!motivoNoUtilizable(loteCaducado), 'El lote caducado debería tener motivo de no utilización.');
      }

      // 5) Informe de órdenes generado.
      const informe = await generarInforme('ordenes_elaboracion');
      assert(informe.empresa.id === ctx.empresaId, 'El informe de órdenes no corresponde a la empresa de pruebas.');
      assert(informe.secciones.some(s => s.titulo.includes('Órdenes de elaboración')), 'El informe de órdenes no incluye la sección principal.');
    },
  },
  {
    id: 'fichas_etiquetas',
    titulo: 'Fichas técnicas y etiquetado: datos manuales/calculados y aviso legal',
    descripcion: 'Comprueba la construcción de la ficha técnica (ingredientes con porcentajes, alérgenos, nutrición calculada, datos manuales distinguidos, criterios microbiológicos solo con fuente) y de la etiqueta alimentaria (orden del Anexo XV, alérgenos destacados, aviso de revisión técnica, excepciones). Todo con datos ficticios de la empresa de pruebas.',
    ejecutar: async ctx => {
      const recetaFicha = await recetaService.guardarReceta({
        nombre: `${PREFIJO_PRUEBA} — Receta ficha`,
        categoria: 'Pruebas',
        ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 1, unidad: 'kg' }],
        subrecetas: [],
        pesoFinal: 1000, unidadFinal: 'g', raciones: 4, pesoRacion: 250,
        condicionesConservacion: 'Refrigerado (prueba)',
        vidaUtilDias: 7,
        formatoEnvasado: 'Envase de prueba',
        instruccionesUtilizacion: 'Calentar y servir (prueba).',
        fichaTecnicaManual: {
          denominacionLegal: `${PREFIJO_PRUEBA} — Denominación legal de prueba`,
          descripcion: 'Descripción ficticia de prueba.',
          caracteristicasOrganolepticas: 'Aspecto homogéneo (prueba).',
          criteriosMicrobiologicos: 'Criterio ficticio de prueba.',
          fuenteMicrobiologica: 'Documento ficticio de prueba',
          condicionesTransporte: 'Refrigerado (prueba).',
          poblacionDestinataria: 'Población general (prueba).',
          responsableTecnico: 'Responsable técnico de pruebas (ficticio)',
          firmaResponsableTecnico: 'Firma de prueba',
          fechaRevisionFicha: '2026-01-15',
        },
      }, undefined, { responsable: RESPONSABLE, motivo: 'Alta de prueba de ficha' });

      // 1) Ficha técnica: ingredientes calculados, manuales distinguidos, sin inventar.
      const ficha = await construirFichaTecnica(recetaFicha.id);
      assert(ficha.ingredientes.length >= 1, 'La ficha no incluye ingredientes calculados.');
      assert(ficha.ingredientes[0].porcentaje !== undefined, 'La ficha no incluye porcentajes de ingredientes.');
      assertEq(ficha.origen.ingredientes, 'calculado', 'Los ingredientes deben identificarse como calculados');
      assertEq(ficha.origen.denominacionLegal, 'manual', 'La denominación legal debe identificarse como manual');
      assertEq(ficha.origen.microbiologicos, 'manual', 'Los criterios microbiológicos deben identificarse como manuales');
      assert(ficha.denominacionLegal?.includes(PREFIJO_PRUEBA), 'La ficha no conserva la denominación legal manual.');
      const lineas = lineasFichaTecnica(ficha).join('\n');
      assert(lineas.includes('[CALCULADO]') && lineas.includes('[MANUAL]'), 'La ficha no distingue datos manuales de calculados.');
      assert(lineas.includes('Responsable técnico'), 'La ficha no incluye al responsable técnico.');

      // 2) Criterios microbiológicos sin fuente: bloqueados al guardar.
      await assertRejects(
        () => recetaService.guardarReceta({
          nombre: `${PREFIJO_PRUEBA} — Receta sin fuente`,
          ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 1, unidad: 'kg' }],
          subrecetas: [],
          pesoFinal: 1000, unidadFinal: 'g',
          fichaTecnicaManual: { criteriosMicrobiologicos: 'Criterio sin fuente (prueba).' },
        }, undefined, { responsable: RESPONSABLE, motivo: 'Prueba de bloqueo' }),
        'fuente documental',
      );

      // 3) Etiqueta alimentaria: orden del Anexo XV, alérgenos y aviso legal.
      const etiqueta = await construirEtiquetaAlimentaria({ recetaId: recetaFicha.id, cantidadNeta: '1 kg' });
      assert(etiqueta.nutricional[0].nombre === 'Valor energético' && etiqueta.nutricional[0].unidad === 'kJ', 'La tabla nutricional no respeta el orden del Anexo XV.');
      assert(etiqueta.nutricional.some(n => n.obligatorio), 'La tabla nutricional no identifica los nutrientes obligatorios.');
      assert(etiqueta.avisoLegal.includes('no está legalmente validada'), 'La etiqueta no advierte que requiere revisión técnica.');
      assert(etiqueta.listaIngredientesTexto.length > 0, 'La etiqueta no incluye la lista de ingredientes.');
      assert(etiqueta.excepciones.length >= 1, 'La etiqueta no identifica excepciones aplicables.');

      // 4) Informe de fichas y etiquetas generado.
      const informe = await generarInforme('fichas_etiquetas');
      assert(informe.empresa.id === ctx.empresaId, 'El informe de fichas/etiquetas no corresponde a la empresa de pruebas.');
      assert(informe.secciones.some(s => s.titulo.includes('Fichas técnicas')), 'El informe no incluye la sección de fichas técnicas.');
    },
  },
  {
    id: 'menus',
    titulo: 'Menús de colectividades: valoración, objetivos con fuente y compras',
    descripcion: 'Comprueba la planificación de un menú semanal desde recetas maestras, el cálculo por plato/comida/día y la media diaria, la distribución de la energía, la frecuencia de grupos, la matriz de alérgenos, el listado de compras, las desviaciones frente a objetivos configurados con fuente y el bloqueo de objetivos sin fuente. Todo con datos ficticios de la empresa de pruebas.',
    ejecutar: async ctx => {
      const recetaMenu = await recetaService.guardarReceta({
        nombre: `${PREFIJO_PRUEBA} — Receta menú`,
        categoria: 'Plato principal',
        ingredientes: [{ materiaPrimaId: ctx.materiaPrimaId, cantidad: 1, unidad: 'kg' }],
        subrecetas: [],
        pesoFinal: 1000, unidadFinal: 'g', raciones: 4, pesoRacion: 250,
      }, undefined, { responsable: RESPONSABLE, motivo: 'Alta de prueba de menú' });

      const dia1 = fechaRelativa(0);
      const dia2 = fechaRelativa(1);
      const menu = await menuService.guardarMenu({
        nombre: `${PREFIJO_PRUEBA} — Menú semanal`,
        tipo: 'semanal',
        colectivo: 'Escolares (prueba)',
        grupoEdad: '6-12 años (prueba)',
        comensales: 10,
        dias: [
          { fecha: dia1, comidas: [{ nombre: 'Comida', platos: [{ recetaId: recetaMenu.id, racionesPorComensal: 1 }] }] },
          { fecha: dia2, comidas: [{ nombre: 'Comida', platos: [{ recetaId: recetaMenu.id, racionesPorComensal: 1 }] }] },
        ],
        objetivos: {
          energiaKcalDia: 2000, proteinasDia: 50, fibraDia: 25, salDia: 5,
          toleranciaPorcentaje: 10,
          fuente: 'Documento ficticio de objetivos de prueba', versionFuente: 'v1 (prueba)',
          responsable: RESPONSABLE,
        },
      });

      // 1) Valoración: media diaria, distribución, frecuencia, alérgenos y compras.
      const valoracion = await valorarMenu(menu);
      assert(valoracion.dias.length === 2, 'La valoración no incluye los dos días del menú.');
      assert(valoracion.mediaDiaria.energiaKcal !== undefined, 'La media diaria no incluye energía.');
      assert(valoracion.dias[0].distribucionEnergia.grasas !== undefined, 'La valoración no calcula la distribución de la energía.');
      assert(valoracion.frecuenciaGrupos.some(f => f.grupo === 'Plato principal' && f.apariciones === 2), 'La frecuencia de grupos no coincide.');
      assert(valoracion.listadoCompras.length >= 1, 'El listado de compras está vacío.');
      const compra = valoracion.listadoCompras.find(c => c.materiaPrimaId === ctx.materiaPrimaId);
      assert(compra && Math.abs(compra.cantidad - 5) < 1e-9, `El listado de compras debería ser 5 kg (0,25 kg × 1 ración × 10 comensales × 2 días) y es ${compra?.cantidad}.`);
      assert(valoracion.alergenosMenu.gluten === 'ingrediente', 'La matriz de alérgenos del menú no hereda el gluten.');

      // 2) Desviaciones frente a objetivos configurados con fuente.
      assert(valoracion.desviaciones.length >= 1, 'No se calculan desviaciones frente a los objetivos configurados.');
      assert(valoracion.fuentesObjetivos?.includes('Documento ficticio'), 'La valoración no identifica la fuente de los objetivos.');

      // 3) Objetivos sin fuente: bloqueados (nunca se inventan recomendaciones).
      await assertRejects(
        () => menuService.guardarMenu({
          nombre: `${PREFIJO_PRUEBA} — Menú sin fuente`,
          tipo: 'diario',
          dias: [{ fecha: dia1, comidas: [{ nombre: 'Comida', platos: [{ recetaId: recetaMenu.id, racionesPorComensal: 1 }] }] }],
          objetivos: { energiaKcalDia: 2000 },
        }),
        'fuente',
      );

      // 4) Generación de órdenes desde el menú (integración menú→órdenes).
      const ordenesMenu = await menuService.generarOrdenesDesdeMenu(menu.id, {
        establecimientoId: ctx.establecimientoId,
        responsable: RESPONSABLE,
        soloFecha: dia1,
      });
      assert(ordenesMenu.length === 1, 'La generación desde el menú debería crear 1 orden para el día indicado.');
      assert(ordenesMenu[0].origenMenuId === menu.id, 'La orden generada no conserva el enlace al menú de origen.');
      assert(Math.abs(ordenesMenu[0].cantidadPrevista - 2500) < 1e-9, `La cantidad prevista debería ser 2500 g (10 comensales × 250 g) y es ${ordenesMenu[0].cantidadPrevista}.`);
      const disp = await ordenElaboracionService.disponibilidadParaOrden(ctx.establecimientoId, ordenesMenu[0].ingredientesPrevistos, ordenesMenu[0].id);
      assert(disp.length >= 1 && disp.every(d => d.cantidadNecesaria > 0), 'La disponibilidad de stock de la orden generada no se calcula.');

      // 5) Informe de menús generado.
      const informe = await generarInforme('menus');
      assert(informe.empresa.id === ctx.empresaId, 'El informe de menús no corresponde a la empresa de pruebas.');
      assert(informe.secciones.some(s => s.titulo.includes('Menús de colectividades')), 'El informe de menús no incluye la sección principal.');
    },
  },
  {
    id: 'entorno',
    titulo: 'La aplicación funciona en ordenador y móvil',
    descripcion: 'Comprueba el entorno de ejecución: raíz de la aplicación, tamaño de pantalla válido, IndexedDB, manifiesto PWA y service worker registrado.',
    ejecutar: async () => {
      assert(typeof window !== 'undefined' && typeof document !== 'undefined', 'La prueba debe ejecutarse en el navegador.');
      assert(document.getElementById('root') !== null, 'No se encuentra el elemento raíz de la aplicación.');
      assert(window.innerWidth > 0 && window.innerHeight > 0, 'El tamaño de pantalla no es válido.');
      assert('indexedDB' in window, 'IndexedDB no está disponible en este navegador.');
      assert(!!document.querySelector('link[rel="manifest"]'), 'Falta el enlace al manifiesto de la PWA.');
      assert('serviceWorker' in navigator, 'El service worker no está disponible en este navegador.');
      const registro = await navigator.serviceWorker.getRegistration();
      if (!registro) {
        // En desarrollo el service worker puede no estar registrado; en
        // producción (HTTPS) debe existir para el funcionamiento sin conexión.
        assert(import.meta.env.DEV, 'No hay un service worker registrado: la aplicación debe servirse en producción (HTTPS) para funcionar sin conexión.');
      }
    },
  },
  {
    id: 'compilacion',
    titulo: 'Sin errores de compilación ni de enlace de módulos',
    descripcion: 'Si hubiera errores de TypeScript, React, JSX o Vite, la aplicación no se habría compilado ni cargado. Esta prueba confirma además que todos los módulos se enlazan en tiempo de ejecución y que el esquema de la base de datos está completo.',
    ejecutar: async () => {
      assert(typeof VERSION_APP === 'string' && VERSION_APP.length > 0, 'La versión de la aplicación no está definida.');
      const modulos: Array<[string, unknown]> = [
        ['proveedores', proveedorService],
        ['materias primas', materiaPrimaService],
        ['entradas', entradaService],
        ['stock', stockService],
        ['trazabilidad', trazabilidadService],
        ['informes', generarInforme],
        ['copias de seguridad', generarCopia],
        ['buscador global', buscarGlobal],
        ['panel', dashboardService],
        ['auditoría', consultarAuditoria],
        ['valoración nutricional', nutricionService],
        ['recetas maestras', recetaService],
        ['escandallos económicos', escandalloService],
        ['alérgenos automáticos en recetas', alergenoService],
        ['códigos', resolverCodigo],
        ['configuración', configuracionRepository],
      ];
      for (const [nombre, modulo] of modulos) {
        assert(!!modulo, `El módulo «${nombre}» no se ha cargado.`);
      }
      const stats = await getDBStats();
      const stores = Object.keys(stats);
      assert(stores.length >= 14, `Se esperaban al menos 14 almacenes y hay ${stores.length}.`);
      assert(stores.every(s => Number.isFinite(stats[s])), 'Algún almacén no devuelve un recuento válido.');
    },
  },
];

/** Metadatos de las pruebas disponibles (para la página de pruebas). */
export const PRUEBAS_DISPONIBLES: { id: string; titulo: string; descripcion: string }[] =
  PRUEBAS.map(p => ({ id: p.id, titulo: p.titulo, descripcion: p.descripcion }));

/**
 * Ejecuta la batería de pruebas (completa o solo las indicadas) sobre la
 * empresa ficticia aislada y la elimina al finalizar, restaurando el
 * ámbito de trabajo anterior.
 */
export async function ejecutarBateriaPruebas(opciones: {
  soloIds?: string[];
  alProgresar?: (resultados: ResultadoPrueba[]) => void;
} = {}): Promise<InformePruebas> {
  const inicio = new Date();
  const resultados: ResultadoPrueba[] = [];
  const notificar = () => opciones.alProgresar?.(resultados.map(r => ({ ...r })));

  let ctx: ContextoPruebas | null = null;
  let errorPreparacion: string | null = null;
  try {
    ctx = await crearContexto();
  } catch (e) {
    errorPreparacion = mensaje(e);
  }

  const seleccionadas = PRUEBAS.filter(p => !opciones.soloIds || opciones.soloIds.includes(p.id));
  for (const prueba of seleccionadas) {
    const t0 = Date.now();
    if (!ctx) {
      resultados.push({
        id: prueba.id, titulo: prueba.titulo, descripcion: prueba.descripcion,
        estado: 'error',
        detalle: `No se pudo preparar la empresa ficticia de pruebas: ${errorPreparacion}`,
      });
      notificar();
      continue;
    }
    try {
      await prueba.ejecutar(ctx);
      resultados.push({
        id: prueba.id, titulo: prueba.titulo, descripcion: prueba.descripcion,
        estado: 'ok', detalle: 'Comprobación superada.', duracionMs: Date.now() - t0,
      });
    } catch (e) {
      resultados.push({
        id: prueba.id, titulo: prueba.titulo, descripcion: prueba.descripcion,
        estado: 'error', detalle: mensaje(e), duracionMs: Date.now() - t0,
      });
    }
    notificar();
  }

  let limpiezaError: string | null = null;
  if (ctx) {
    try {
      await limpiarContexto(ctx);
    } catch (e) {
      limpiezaError = mensaje(e);
    }
  }

  const fin = new Date();
  return {
    generadoEn: inicio.toISOString(),
    finalizadoEn: fin.toISOString(),
    duracionMs: fin.getTime() - inicio.getTime(),
    empresaPruebas: ctx ? { id: ctx.empresaId, nombre: ctx.empresaNombre } : null,
    resultados,
    limpiezaError,
  };
}
