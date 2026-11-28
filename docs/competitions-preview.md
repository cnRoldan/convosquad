# Competiciones — primera versión web

Implementada el 28 de noviembre de 2026. No requiere una migración de base de datos ni activa recogida histórica.

## Acceso y comportamiento

- `/competitions`: cuarta pestaña del club, trofeo, accesible a jugadores y capitanes.
- `/competitions-preview`: vista pública para revisar la propuesta sin iniciar sesión. Empieza con una copia real de datos públicos de WABI SABI consultados el 28/11/2026; se identifica expresamente como ejemplo sin conexión al club local.
- Seleccionar un enlace `https://virtualprogaming.com/team/<slug>` consulta VPG en vivo. La selección se guarda únicamente en este dispositivo, por usuario y club (la vista pública tiene su propio ámbito). No modifica la vinculación del club de otros usuarios.
- La selección no se hace por coincidencia de nombres. No se atribuyen los datos de WABI SABI a otros clubes automáticamente.
- Jornada: Hoy, siete días desde hoy y calendario completo consultado. Si hoy no hay partidos, muestra el siguiente encuentro. Fechas/horas en la zona local del dispositivo; su renderizado espera a la hidratación web para evitar discrepancias con el servidor.
- Ligas: se descubren las combinaciones competición/temporada presentes en el calendario VPG del equipo. Incluye VPG y VPG Zero sin conectores por comunidad; una tercera liga aparece cuando VPG publica partidos de ella y se actualiza la vista.
- Clasificación completa: equipo, posición, PJ, V, E, D, GF, GC, DG y puntos. La columna del equipo permanece fija y los datos se desplazan horizontalmente. La fila del club se resalta. Orden y posiciones corresponden al orden publicado por VPG; no se recalculan desempates.
- Rival: posición, puntos, partidos y enfrentamientos con el club en el calendario consultado. No presenta esos enfrentamientos como sus últimos resultados globales. Enlaces a la fuente original.
- Actualización manual y cada cinco minutos mientras está montada la pantalla de datos en vivo. Fallos conservan la copia cargada con aviso de desactualización. Se muestra la fecha de consulta de origen.
- Textos en español, inglés, alemán, francés, italiano y portugués de Portugal.

## Conector

`netlify/functions/vpg.mjs` expone una consulta GET al proveedor fijo `api.virtualprogaming.com/public`. Rechaza slugs arbitrarios o rutas. No acepta una URL de destino, no lee credenciales de VPG y no escribe en VPG.

Consultas: ficha del equipo, hasta 50 encuentros programados y 50 finalizados, y tablas por competición y temporada explícita. Deduplicación por ID de encuentro. Como protección de coste se cargan como máximo ocho tablas. Se indica posible truncamiento si se alcanzan los límites; el calendario puede contener torneos sin tabla de liga. No se promete recuperar todas las competiciones históricas o participaciones sin partidos publicados.

Caché de proceso acotada a 40 equipos, dos minutos, más caché HTTP corta. Timeouts de origen y cliente. Una tabla fallida no elimina otras ligas ni el calendario. Errores externos se convierten en mensajes genéricos, sin devolver cuerpos arbitrarios del proveedor.

## Pendiente para una integración completa

Vinculación confirmada y compartida del club con permisos del capitán; búsqueda guiada por nombre/ID EA; almacenamiento y tareas de sincronización en servidor; histórico, detección explícita de altas de competición y revisión de participaciones activas; asociación con partidos EA y estadísticas de jugadores; convocatorias asociadas a encuentros. VPL/AFJ no se integra en esta fase.

No se han generado ni enviado binarios a las tiendas. El código queda acumulado para 1.1.2, con publicación web para revisión.

## Validación

- Pruebas del conector: separación de temporadas, nueva competición en siguiente consulta, deduplicación, ceros programados sin resultado, fallo parcial, validación de enlaces y filtros de fecha local.
- Navegador: vista móvil, navegación a clasificación y rival, 320 px sin desbordamiento de página, selección explícita, persistencia, error con datos conservados y acceso a la cuarta pestaña del club.
- TypeScript, ESLint, suite de pruebas unitarias y exportación web.
