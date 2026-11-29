# Competiciones — primera versión web

Implementada el 28 de noviembre de 2026. Incluye vinculación persistente e histórico EA; véase `ea-history.md`.

## Acceso y comportamiento

- `/competitions`: cuarta pestaña del club, con trofeo. Si no está vinculado, los capitanes ven un buscador de clubes de EA (PS5 / Xbox Series X|S / PC, grupo `common-gen5`). Los jugadores ven que un capitán debe vincularlo.
- La búsqueda muestra resultados separados por ID y, cuando EA lo publica, el estadio. Seleccionar un resultado no guarda nada: requiere confirmación explícita. No se solicitan credenciales de EA.
- La vinculación se guarda en `club_ea_links`, compartida entre miembros. RLS y RPC restringen lectura a miembros activos y cambios a capitanes. Las confirmaciones antiguas se rechazan si otro capitán cambió la vinculación.
- `/competitions-preview`: vista pública para probar el mismo buscador y confirmación sin iniciar sesión. La selección es solo una demostración en memoria; no escribe vínculos reales. El ejemplo guardado de WABI SABI se abre únicamente mediante un botón explícito.
- Los antiguos enlaces VPG guardados localmente no se convierten en una vinculación EA sin confirmación.
- Una vez vinculado EA, se buscan candidatos VPG por nombre y se verifican contra el identificador y nombre EA publicados en la ficha VPG. Solo una coincidencia única y una búsqueda completa abren automáticamente el equipo. Nombres parecidos o varios candidatos no se vinculan a ciegas. Equipos renombrados que ya no se encuentren por nombre pueden requerir una revisión posterior.
- La búsqueda VPG se repite al actualizar y cada cinco minutos con la pantalla montada. Dentro del equipo se descubren las combinaciones liga/temporada del calendario: VPG normal, VPG Zero y nuevas ligas publicadas allí.
- Jornada: Hoy, siete días desde hoy y calendario consultado. Si no hay partidos, muestra el siguiente. Horas locales al dispositivo.
- Clasificación completa, equipos fijos al desplazar estadísticas horizontalmente y fila del club resaltada. Se conserva el orden de VPG; no se recalculan desempates.
- Rival: posición, puntos, partidos y enfrentamientos con nuestro club en el calendario consultado; no se presentan como sus últimos resultados globales.
- Fallos de actualización conservan datos cargados con aviso; un error de VPG no elimina la vinculación EA. La recogida EA continúa en servidor independientemente de VPG.
- Textos en los seis idiomas de la app.

## Conector

`netlify/functions/vpg.mjs` expone una consulta GET al proveedor fijo `api.virtualprogaming.com/public`. Rechaza slugs arbitrarios o rutas. No acepta una URL de destino, no lee credenciales de VPG y no escribe en VPG.

Consultas: ficha del equipo, hasta 50 encuentros programados y 50 finalizados, y tablas por competición y temporada explícita. Deduplicación por ID de encuentro. Como protección de coste se cargan como máximo ocho tablas. Se indica posible truncamiento si se alcanzan los límites; el calendario puede contener torneos sin tabla de liga. No se promete recuperar todas las competiciones históricas o participaciones sin partidos publicados.

Caché de proceso acotada a 40 equipos, dos minutos, más caché HTTP corta. Timeouts de origen y cliente. Una tabla fallida no elimina otras ligas ni el calendario. Errores externos se convierten en mensajes genéricos, sin devolver cuerpos arbitrarios del proveedor.

## Pendiente para una integración completa

El histórico EA ya dispone de almacenamiento y sincronización propios. Quedan pendientes el almacenamiento histórico de competiciones VPG, la detección explícita de altas de competición, la asociación entre encuentros VPG y EA y las convocatorias asociadas a encuentros. VPL/AFJ no se integra en esta fase.

No se han generado ni enviado binarios a las tiendas. El código queda acumulado para 1.1.2, con publicación web para revisión.

## Validación

- Pruebas del conector: separación de temporadas, nueva competición en siguiente consulta, deduplicación, ceros programados sin resultado, fallo parcial, búsqueda EA, comprobación de identificadores VPG y filtros de fecha local.
- Navegador: vista móvil, navegación a clasificación y rival, 320 px sin desbordamiento de página, selección explícita, persistencia, error con datos conservados y acceso a la cuarta pestaña del club.
- TypeScript, ESLint, suite de pruebas unitarias y exportación web.

## Vinculación EA y migración

`netlify/functions/ea-clubs.mjs` consulta el buscador público observado en la web EA y resuelve candidatos VPG mediante su clasificación/buscador de equipos. Utiliza proveedores fijos, límites de candidatos, caché acotada, timeout y errores genéricos. No modifica ninguno de los proveedores.

Migración `20261128000300_club_ea_link.sql`: tabla con club, ID y nombre EA, plataforma, autor y fechas; lectura solo para miembros; RPC de escritura exclusiva de capitanes; bloqueo de club para serializar confirmaciones y rechazo de una selección basada en una vinculación obsoleta. Conservar `linked_at` al confirmar el mismo equipo mantiene el inicio del histórico. El capitán declara cuál es su equipo; esta vinculación no certifica propiedad de una cuenta EA.

Pruebas SQL cubren permisos, aislamiento entre clubes, validación, confirmaciones obsoletas y conservación de fecha. Navegador cubre búsqueda inicial, resultados homónimos, cancelar/confirmar, persistencia compartida leída del servidor y vista de jugadores sin permisos de cambio.

### Disponibilidad de EA en producción

La búsqueda directa funciona desde el entorno de investigación, pero no respondió correctamente desde los servidores de producción en la comprobación del 28/11. Si falla EA, el buscador usa el índice público de equipos de VPG y conserva únicamente los que publican nombre e identificador EA. La respuesta y la interfaz identifican esta fuente alternativa y su cobertura limitada; nunca se presenta como una consulta directa actualizada a EA. La detección de VPG vuelve a comprobar el ID y nombre EA publicados en la ficha del proveedor. Un club sin presencia en VPG puede no aparecer mientras EA esté indisponible.

## Desvinculación e identificación visual

- Los capitanes pueden desvincular exclusivamente desde Menú → Editar información, en la ficha del club EA, incluso cuando la detección de VPG falla. Se pide una confirmación con nombre e ID del equipo concreto. Los jugadores no tienen ese control.
- La nueva RPC `unlink_club_ea` usa el mismo bloqueo de club que la vinculación y comprueba el identificador confirmado. Una confirmación antigua no puede eliminar un equipo distinto vinculado entretanto. Si ya no hay vínculo, devuelve false de forma idempotente.
- Se elimina la vinculación `club_ea_links` y se cierra su período de recogida conservando el histórico: no se elimina el club local ni sus miembros, jugadores o convocatorias. Tras el éxito se invalida la lectura anterior y se vuelve al buscador; una consulta pendiente del equipo anterior se cancela al desmontar la vista.
- Migración `20261128000400_unlink_club_ea.sql`; escritura directa y llamadas anónimas continúan prohibidas.
- Cuando EA responde, los resultados y la confirmación muestran el escudo del juego usando la regla publicada por su frontend: `crestAssetId` cuando `selectedKitType='1'`, o `teamId` en el resto de casos. Solo se cargan imágenes del host y ruta de escudos EA previstos. Una carga fallida muestra estado no disponible.
- `regionId` se conserva y, cuando corresponde, se decodifica como ASCII. EA devuelve `SEU3` para Wabi Sabi. Las familias publicadas por EA (SEU, WEU, etc.) se traducen y se conserva el sufijo numérico: SEU3 se muestra como «Sur de Europa 3 (SEU3)», según la identificación confirmada por el usuario. Familias no verificadas permanecen literales. El muestreo de códigos y sus límites se documenta en `docs/ea-club-regions.md`. No se infiere un centro de datos ni latencia.
- La alternativa VPG no publica el escudo del juego, estadio ni región EA en las consultas verificadas. Esos campos permanecen no disponibles; no se utiliza el logo de VPG ni el país del club como sustitutos.
- Se mantienen los datos de identidad EA disponibles aunque falle la consulta posterior de competiciones VPG.

Validación adicional: SQL para unlink, permisos, aislamiento y confirmaciones antiguas; navegador para cancelar/confirmar, lectura tras recargar, jugador sin botón, cambio concurrente e imagen/región durante búsqueda y confirmación.

### Petición de búsqueda de EA compatible con su web

El 28/11/2026 el usuario aportó la petición del navegador. Una prueba temporal y protegida en el backend comparó cabeceras: el agente por defecto y un agente propio de ConvoSquad provocaron un cierre de la conexión HTTP/2; el `User-Agent` compatible con el navegador aportado devolvió HTTP 200 y cinco clubes. No hicieron falta las cabeceras `sec-ch-ua`. Se retiró el diagnóstico temporal al terminar.

El conector aplica las cabeceras compatibles únicamente al host EA, sin credenciales ni cookies. VPG mantiene su petición habitual y continúa como alternativa identificada si EA falla. La búsqueda incorpora además partidos, victorias y mejor división del resultado histórico de EA, cuando existen, para distinguir clubes homónimos. No son estadísticas del histórico propio de ConvoSquad.

La gestión de la vinculación (cambiar/desvincular y modal) se muestra exclusivamente en Menú → Editar información para capitanes. Ambos accesos comparten el mismo buscador y la misma RPC; Competiciones solo inicia la vinculación cuando falta y después consulta los datos.

### Panel tras vincular EA

Al confirmar se conserva el ID EA en la vinculación compartida. Competiciones abre siempre el panel del club vinculado con Jornada, Ligas e Histórico, incluso mientras identifica su equipo en VPG o si esa consulta falla. En esos casos se indica el estado y se puede reintentar; no se presentan ventanas aún no consultadas como calendarios vacíos. Un fallo de red al volver a identificar VPG conserva la asociación previamente comprobada y los datos ya cargados. La gestión del vínculo continúa exclusivamente en Editar información.

### Confirmación visible y actualización compartida

Seleccionar un resultado oculta el buscador y la lista y abre un modal centrado. Solo se puede confirmar o cancelar; el guardado permanece bloqueado hasta recibir una respuesta válida con el ID elegido. Un error mantiene el modal sin anunciar una vinculación inexistente. Tras confirmar desde Editar información se abre Competiciones automáticamente. Las mutaciones invalidan las lecturas de ambas pantallas, por cuenta y club, incluidas las pestañas que ya estaban montadas. La vista previa pública sigue sin guardar vínculos reales.

## Lectura de la jornada en móvil

En Jornada → Hoy se muestran, por hora local y en orden cronológico, todos los partidos del club de ese día que devuelve VPG: tanto los programados como los disputados, aunque sean de competiciones diferentes. Sólo si hoy está vacío se ofrece el próximo encuentro. La vinculación EA se puede desplegar al final de Jornada o Ligas y no ocupa espacio al abrir la clasificación o un rival.

En la clasificación, el nombre, el escudo y los puntos quedan fijos al deslizar el resto de métricas; «Tu club» identifica la fila sin depender del color. En los enfrentamientos del rival, «Ver competición» abre esa liga y no se muestra si el calendario no trae una liga accesible.

Los escudos usan los identificadores publicados por VPG en el equipo, los partidos y la clasificación, con el mismo destino HTTPS de imágenes de su web. Se reutilizan por slug exacto sin añadir peticiones a la API de competiciones. Si falta el identificador o no carga la imagen, se conservan las iniciales.

La pantalla utiliza las tarjetas, botones secundarios, filtros y botón de vuelta compartidos con Plantilla, Convocatoria y el Histórico del club. Se actualiza al deslizar hacia abajo desde arriba en móvil (también en la web táctil); mantiene su actualización periódica automática y solo ofrece «Reintentar» ante fallos de carga.

## Hora de la jornada

En Competiciones de un club registrado, «Hoy» y «Esta semana» siguen la zona horaria configurada del club. Las fechas y horas de los partidos usan esa misma zona y la tarjeta la identifica. La vista previa sin un club seleccionado sigue usando la hora local del dispositivo. El filtro usa la fecha del inicio programado de cada partido, no reúne automáticamente encuentros de fechas distintas solo por compartir el número de jornada del organizador.
