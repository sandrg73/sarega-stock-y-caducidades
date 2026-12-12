# Verificación de empresas, establecimientos y ubicaciones

El flujo **Verificar inventario** de GitHub Actions compila Vite y ejecuta `tests/inventario.spec.ts` en Chromium sobre esa compilación. Se activa al subir cambios, abrir una solicitud de cambios o iniciarlo desde la pestaña **Actions**. No publica la aplicación.

Cada prueba abre un contexto nuevo con su propio IndexedDB y usa datos ficticios: dos empresas y tres establecimientos. No accede al perfil de navegador ni a los datos del usuario.

| Recorrido | Comprobaciones |
|---|---|
| Cambio de ámbito | Visibilidad de lotes por empresa y establecimiento, rechazo de un enlace directo ajeno a la sede, selección persistente tras recargar, y aislamiento en Alertas y en el detalle del panel. |
| Ubicación de lotes | Reinicio de almacén y zona al cambiar de establecimiento, alta con ubicación de catálogo, conservación del texto legado al reasignar, bloqueo al quitar una zona en uso y actualización de la búsqueda tras renombrarla. |

GitHub Actions conserva el informe de Playwright y las trazas de los fallos como artefactos. La ejecución y su resultado no se han observado desde la sesión de edición. Estas pruebas no sustituyen una comprobación con una copia anonimizada de datos reales ni prueban todos los flujos de stock y respaldo.
