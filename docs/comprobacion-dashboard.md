# SAREGA PRO — comprobación del panel principal

Alcance: revisión estática del cálculo, la presentación y la navegación. No se ha ejecutado la compilación ni la prueba en navegador. No se han modificado datos reales ni desplegado cambios.

## Indicadores y acceso a los registros

| Indicador | Criterio en código | Acceso |
|---|---|---|
| Proveedores activos | Activos y no eliminados de la empresa actual. | Detalle → ficha del proveedor. |
| Materias primas | Fichas no eliminadas, incluidas las inactivas. | Detalle → ficha de la materia prima. |
| Lotes disponibles | Existencias positivas y aptas según las reglas de stock. | Detalle → ficha del lote. |
| Productos caducados | Productos distintos con lotes caducados y existencias. | Detalle → lotes afectados. |
| Productos próximos a caducar | Productos distintos con existencias que alcanzan su fecha de caducidad entre hoy y el umbral global, ambos incluidos. No suma fechas de consumo preferente. | Detalle → lotes afectados. |
| Consumo preferente superado | Productos distintos con existencias cuya fecha de consumo preferente ya pasó, salvo lotes marcados explícitamente como caducados. | Detalle → lotes afectados. |
| Stock mínimo | Materias activas con stock apto positivo, igual o inferior al mínimo, en la unidad de su ficha. | Detalle → fichas de materias. |
| Agotados | Materias activas sin stock apto en la unidad de su ficha; pueden conservar stock físico no apto. | Detalle → fichas de materias. |
| Valor del inventario | Stock físico a coste unitario por lote; se indica si faltan costes y no se imputan como coste cero. | Detalle por lote → ficha. |
| Últimas entradas y salidas | Hasta cinco de cada tipo, ordenadas por fecha y hora. No incluye ajustes como salidas. | Detalle desplegable del movimiento exacto, con acceso adicional al lote si no está archivado. |
| Alertas vigentes | Lotes con existencias y fecha vencida, próxima o no válida. No hay estado persistente de resolución; el listado general de Alertas usa su propio semáforo. | Detalle → lotes afectados; acceso adicional a Alertas. |
| Última copia de seguridad | Fecha de la última exportación completa generada en ese navegador. No acredita descarga, integridad ni restauración. | Acceso directo a Seguridad. |

Las rutas de destino están declaradas en `src/App.tsx`. Los módulos de proveedores, materias primas y lotes leen respectivamente `proveedor`, `materia` y `lote` de la URL; resuelven el ID dentro del catálogo de la empresa y retiran el parámetro al cerrar la ficha. Las tarjetas se recalculan al abrir el panel o pulsar «Actualizar».

## Gráficos

- **Evolución del stock:** últimos 30 días, por unidad; solo lotes con historial conciliado. Se informa cuántos se excluyen.
- **Vencimientos:** 30 días desde hoy, separados por caducidad y consumo preferente.
- **Consumos:** salidas de consumo registradas en los últimos 30 días, por unidad.
- **Pérdidas económicas:** mermas y retiradas registradas como merma en los últimos 30 días; se indica cuántas no tienen coste y no se estima su valor.

## Prueba pendiente en un perfil aislado

1. Abrir la app sin empresa y con una empresa vacía. Comprobar el enlace a migración, los ceros y los estados sin datos, sin generar registros de demostración.
2. Usar dos empresas de prueba con registros distintos. En una, incluir un proveedor inactivo, materias sin stock y en el mínimo, y lotes de distintos estados y unidades. Confirmar los recuentos, la ausencia de registros de la otra empresa y los enlaces a ficha, incluido un enlace a un ID inexistente.
3. Verificar los límites de fecha: ayer, hoy, el día del umbral y el siguiente. Introducir dos lotes del mismo producto para comprobar que la tarjeta cuenta el producto una sola vez y muestra ambos lotes.
4. Registrar una entrada, un consumo y una merma y comprobar el detalle y las series al volver al panel. Probar un lote sin historial conciliado y una merma sin coste. Verificar también los gráficos en una pantalla estrecha.
5. Generar primero una copia por empresa y después una completa. Solo la completa debe cambiar la fecha del panel. Verificar la descarga y restauración en un perfil separado; el panel no valida ninguna de las dos.

El requisito de **alertas pendientes de resolver** queda abierto hasta que exista un flujo de resolución persistente. El resto de los puntos anteriores están conectados en código, a falta de la validación en ejecución.
