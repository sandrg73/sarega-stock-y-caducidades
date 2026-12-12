import { expect, test } from '@playwright/test';
import { DB_NAME } from '../src/db/schema';

const loteNuevo = 'LOTE-NUEVO-NORTE';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('No hay una empresa configurada', { exact: true })).toBeVisible();
  // El contexto de Playwright es nuevo para cada prueba; no abre el perfil del usuario.
  await page.evaluate(async (nombreDB) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const peticion = indexedDB.open(nombreDB);
      peticion.onsuccess = () => resolve(peticion.result);
      peticion.onerror = () => reject(peticion.error);
    });
    const fecha = new Date().toISOString();
    const base = (id: string) => ({ id, createdAt: fecha, updatedAt: fecha });
    const tx = db.transaction(['empresas', 'establecimientos', 'materiasPrimas', 'proveedores', 'lotes'], 'readwrite');
    const terminado = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    for (const [empresaId, nombre, cif] of [['a', 'Alfa', 'A00000001'], ['b', 'Beta', 'B00000002']]) {
      tx.objectStore('empresas').add({ ...base(empresaId), nombre, cif, activa: true });
      tx.objectStore('materiasPrimas').add({ ...base(`materia-${empresaId}`), empresaId, nombre: `Materia ${nombre}`, unidad: 'kg', diasAlertaCaducidad: 7, activa: true });
      tx.objectStore('proveedores').add({ ...base(`proveedor-${empresaId}`), empresaId, nombre: `Proveedor ${nombre}`, activo: true });
    }
    for (const [id, empresaId, nombre, almacen, zona, numeroLote] of [
      ['norte', 'a', 'Norte', 'Cámara Norte', 'Estante Norte', 'LOTE-LEGADO'],
      ['sur', 'a', 'Sur', 'Cámara Sur', 'Estante Sur', 'LOTE-SUR'],
      ['central', 'b', 'Central', '', '', 'LOTE-BETA'],
    ]) {
      tx.objectStore('establecimientos').add({ ...base(id), empresaId, nombre, activo: true,
        almacenes: almacen ? [{ id: `almacen-${id}`, nombre: almacen, zonas: [{ id: `zona-${id}`, nombre: zona }] }] : [] });
      tx.objectStore('lotes').add({ ...base(`lote-${id}`), empresaId, establecimientoId: id, materiaPrimaId: `materia-${empresaId}`,
        proveedorId: `proveedor-${empresaId}`, numeroLote, fechaEntrada: '2024-01-01', fechaCaducidad: '2024-02-01',
        cantidadInicial: 5, cantidadActual: 5, estado: 'caducado', unidad: 'kg',
        ...(id === 'sur' ? { almacenId: `almacen-${id}`, zonaId: `zona-${id}` } : { ubicacion: 'Pasillo antiguo' }) });
    }
    tx.objectStore('materiasPrimas').add({ ...base('materia-aceite'), empresaId: 'a', nombre: 'Aceite', unidad: 'L', diasAlertaCaducidad: 7, activa: true });
    tx.objectStore('lotes').add({ ...base('lote-archivado'), empresaId: 'a', establecimientoId: 'norte', materiaPrimaId: 'materia-a', proveedorId: 'proveedor-a',
      numeroLote: 'LOTE-ARCHIVADO', fechaEntrada: '2023-01-01', fechaCaducidad: '2023-02-01', cantidadInicial: 5, cantidadActual: 0, estado: 'consumido', unidad: 'kg', deletedAt: fecha });
    try { await terminado; } finally { db.close(); }
  }, DB_NAME);
});

test('la selección aísla los lotes y las fichas enlazadas', async ({ page }) => {
  await page.goto('/lotes');
  const ambito = page.getByRole('region', { name: 'Ámbito de trabajo' });
  const empresa = ambito.getByLabel(/^Empresa/);
  const sede = ambito.getByLabel(/^Establecimiento/);
  await expect(page.getByText('LOTE-LEGADO', { exact: true })).toBeVisible();
  await expect(page.getByText('LOTE-SUR', { exact: true })).toBeVisible();
  await expect(page.getByText('LOTE-BETA', { exact: true })).toHaveCount(0);
  await sede.selectOption('norte');
  await expect(page.getByText('LOTE-LEGADO', { exact: true })).toBeVisible();
  await expect(page.getByText('LOTE-SUR', { exact: true })).toHaveCount(0);
  await page.goto('/lotes?lote=lote-sur');
  await expect(page.getByText('El lote enlazado no está disponible en este catálogo.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await empresa.selectOption('b');
  await expect(page.getByText('LOTE-BETA', { exact: true })).toBeVisible();
  await expect(page.getByText('LOTE-LEGADO', { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(empresa).toHaveValue('b');
  await expect(page.getByText('LOTE-BETA', { exact: true })).toBeVisible();
  await page.goto('/alertas');
  await expect(page.getByText('LOTE-BETA', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('LOTE-LEGADO', { exact: true })).toHaveCount(0);
  await page.goto('/');
  await page.getByRole('button', { name: /Productos caducados/ }).click();
  const detalle = page.getByRole('dialog');
  await expect(detalle.getByRole('link', { name: /LOTE-BETA/ })).toBeVisible();
  await expect(detalle.getByRole('link', { name: /LOTE-LEGADO|LOTE-SUR/ })).toHaveCount(0);
});

test('asigna, conserva y protege almacenes y zonas de los lotes', async ({ page }) => {
  await page.goto('/lotes');
  await page.getByRole('button', { name: 'Nuevo lote', exact: true }).click();
  const dialogo = page.getByRole('dialog');
  const almacen = dialogo.getByLabel(/^Almacén/);
  const zona = dialogo.getByLabel(/^Zona/);
  const establecimiento = dialogo.getByLabel(/^Establecimiento/);
  await establecimiento.selectOption('norte');
  await almacen.selectOption('almacen-norte');
  await zona.selectOption('zona-norte');
  await establecimiento.selectOption('sur');
  await expect(almacen).toHaveValue('');
  await expect(almacen.locator('option[value="almacen-norte"]')).toHaveCount(0);
  await expect(zona).toBeDisabled();
  await establecimiento.selectOption('norte');
  await almacen.selectOption('almacen-norte');
  await zona.selectOption('zona-norte');
  await dialogo.getByLabel(/^Producto/).selectOption('materia-a');
  await dialogo.getByLabel(/^Proveedor/).selectOption('proveedor-a');
  await dialogo.getByLabel(/^Cantidad inicial/).fill('5');
  await dialogo.getByLabel('Fecha de vencimiento').fill('2099-12-31');
  await dialogo.getByLabel('Responsable').fill('Operadora de prueba');
  await dialogo.getByLabel('Número de lote del proveedor').fill(loteNuevo);
  await dialogo.getByRole('button', { name: 'Guardar lote' }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: loteNuevo })).toContainText('Cámara Norte / Estante Norte');

  await page.getByRole('button', { name: 'LOTE-LEGADO', exact: true }).click();
  await expect(dialogo.getByLabel(/^Detalle de ubicación/)).toHaveValue('Pasillo antiguo');
  await almacen.selectOption('almacen-norte');
  await zona.selectOption('zona-norte');
  await dialogo.getByRole('button', { name: 'Guardar lote' }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: 'LOTE-LEGADO' })).toContainText('Cámara Norte / Estante Norte · Pasillo antiguo');

  await page.goto('/empresas');
  await page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Norte', exact: true }) }).getByRole('button', { name: 'Editar establecimiento' }).click();
  await page.getByRole('button', { name: 'Quitar zona', exact: true }).click();
  await page.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(page.getByRole('alert')).toContainText('No se puede quitar un almacén o zona asignados a un lote');
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Norte', exact: true }) }).getByRole('button', { name: 'Editar establecimiento' }).click();
  await page.getByLabel('Zona 1', { exact: true }).fill('Estante renombrado');
  await page.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(page.getByText('Estante renombrado', { exact: false })).toBeVisible();
  await page.goto('/lotes');
  await page.getByRole('textbox', { name: 'Buscar lotes' }).fill('Estante renombrado');
  await expect(page.getByRole('row').filter({ hasText: loteNuevo })).toContainText('Cámara Norte / Estante renombrado');
  await expect(page.getByText('LOTE-SUR', { exact: true })).toHaveCount(0);
});

test('crea el primer almacén y zona sin salir de la ficha', async ({ page }) => {
  await page.goto('/lotes');
  await page.getByRole('region', { name: 'Ámbito de trabajo' }).getByLabel(/^Empresa/).selectOption('b');
  await page.getByRole('button', { name: 'LOTE-BETA', exact: true }).click();
  const ficha = page.getByRole('dialog');
  const detalle = ficha.getByLabel(/^Detalle de ubicación/);
  await expect(ficha.getByLabel(/^Almacén/)).toBeDisabled();
  await expect(detalle).toHaveValue('Pasillo antiguo');
  await detalle.fill('Conservar este detalle');
  await ficha.getByRole('button', { name: 'Crear almacén' }).click();
  await ficha.getByLabel('Nombre del almacén').fill('Almacén Principal');
  await ficha.getByRole('button', { name: 'Guardar almacén' }).click();
  await expect(ficha.getByRole('status')).toContainText('Almacén creado y seleccionado');
  await ficha.getByRole('button', { name: 'Crear zona' }).click();
  await ficha.getByLabel('Nombre de la zona').fill('Estantería A');
  await ficha.getByRole('button', { name: 'Guardar zona' }).click();
  await expect(ficha.getByRole('status')).toContainText('Zona creada y seleccionada');
  await expect(detalle).toHaveValue('Conservar este detalle');
  await ficha.getByRole('button', { name: 'Guardar lote' }).click();
  await expect(ficha).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('row').filter({ hasText: 'LOTE-BETA' })).toContainText('Almacén Principal / Estantería A · Conservar este detalle');
});

test('guarda la valoración nutricional sin convertir campos vacíos en ceros', async ({ page }) => {
  const url = '/materias-primas?materia=materia-a';
  await page.goto(url);
  const ficha = page.getByRole('dialog');
  await ficha.getByLabel(/^Categoría/).fill('Bebidas');
  await ficha.getByRole('tab', { name: 'Nutrición' }).click();
  await ficha.getByLabel(/^Base de referencia/).selectOption('100ml');
  await ficha.getByLabel('Energía (kcal)', { exact: true }).fill('42,5');
  await ficha.getByLabel('Grasas (g)', { exact: true }).fill('0');
  await ficha.getByLabel('Sal (g)', { exact: true }).fill('-1');
  await ficha.getByLabel(/^Fuente/).fill('Etiqueta del proveedor');
  await ficha.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(ficha.getByRole('alert')).toContainText('Sal (g)');
  await ficha.getByLabel('Sal (g)', { exact: true }).fill('');
  await ficha.getByRole('button', { name: 'Guardar ficha' }).click();
  await expect(ficha).toHaveCount(0);
  await page.goto(url);
  await ficha.getByRole('tab', { name: 'Nutrición' }).click();
  await expect(ficha.getByLabel(/^Base de referencia/)).toHaveValue('100ml');
  await expect(ficha.getByLabel('Energía (kcal)', { exact: true })).toHaveValue('42.5');
  await expect(ficha.getByLabel('Grasas (g)', { exact: true })).toHaveValue('0');
  await expect(ficha.getByLabel('Sal (g)', { exact: true })).toHaveValue('');
  await expect(ficha.getByLabel(/^Fuente/)).toHaveValue('Etiqueta del proveedor');
});

test('guarda proveedores con código y muestra su historial sin mezclar sedes', async ({ page }) => {
  await page.goto('/proveedores');
  await page.getByRole('button', { name: 'Nuevo proveedor', exact: true }).click();
  const ficha = page.getByRole('dialog');
  await ficha.getByLabel(/^Razón social/).fill('Distribuciones Alba');
  await ficha.getByLabel('CIF/NIF').fill('B12345678');
  await ficha.getByRole('tab', { name: 'Productos' }).click();
  await ficha.getByRole('checkbox', { name: 'Materia Alfa' }).check();
  await ficha.getByRole('checkbox', { name: 'Aceite' }).check();
  await ficha.getByRole('tab', { name: 'Homologación' }).click();
  await ficha.getByLabel('Estado de homologación').selectOption('homologado');
  await ficha.getByLabel('Fecha de evaluación').fill('2025-01-11');
  await ficha.getByLabel('Evaluación del proveedor').fill('Documentación revisada');
  await ficha.getByRole('tab', { name: 'Incidencias' }).click();
  await ficha.getByRole('button', { name: 'Añadir incidencia' }).click();
  await ficha.getByLabel(/^Fecha/).fill('2025-01-12');
  await ficha.getByLabel(/^Incidencia o no conformidad/).fill('Envase dañado');
  await ficha.getByLabel('Medida correctiva').fill('Solicitar reposición');
  await ficha.getByRole('tab', { name: 'Documentos' }).click();
  await ficha.getByLabel(/Adjuntar documentación/).setInputFiles({ name: 'registro.txt', mimeType: 'text/plain', buffer: Buffer.from('Documento de prueba') });
  await ficha.getByRole('button', { name: 'Guardar proveedor' }).click();
  await expect(ficha).toHaveCount(0);
  const primeraFila = page.getByRole('table').getByRole('row').nth(1);
  await expect(primeraFila).toContainText('Distribuciones Alba');
  await expect(primeraFila).toContainText('PROV-0002');
  await expect(primeraFila).toContainText('Aceite, Materia Alfa');
  await expect(primeraFila).toContainText('Homologado');
  await primeraFila.getByRole('button', { name: 'Distribuciones Alba', exact: true }).click();
  await ficha.getByRole('tab', { name: 'Incidencias' }).click();
  await expect(ficha.getByLabel(/^Incidencia o no conformidad/)).toHaveValue('Envase dañado');
  await expect(ficha.getByLabel('Medida correctiva')).toHaveValue('Solicitar reposición');
  await ficha.getByRole('tab', { name: 'Documentos' }).click();
  await expect(ficha.getByRole('button', { name: 'Descargar registro.txt' })).toBeVisible();
  await ficha.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await page.getByRole('region', { name: 'Ámbito de trabajo' }).getByLabel(/^Establecimiento/).selectOption('norte');
  await page.getByRole('button', { name: 'Proveedor Alfa', exact: true }).click();
  await ficha.getByRole('tab', { name: 'Historial' }).click();
  await expect(ficha.getByRole('row', { name: /Norte.*LOTE-ARCHIVADO.*Archivado/ })).toBeVisible();
  await expect(ficha.getByRole('link', { name: 'LOTE-LEGADO' })).toBeVisible();
  await expect(ficha.getByText('LOTE-SUR', { exact: true })).toHaveCount(0);
});
