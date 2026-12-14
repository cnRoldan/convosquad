# Incidencias de jugadores

Los capitanes registran retrasos, ausencias, abandonos u otras incidencias desde la valoración de la última convocatoria finalizada, durante su plazo de 24 horas. La observación admite 500 caracteres y es obligatoria para «Otra incidencia». Se admite una incidencia de cada tipo por jugador y convocatoria. Registrar una incidencia no cambia el voto, la nota ni los contadores de titularidades y suplencias.

La marca amarilla aparece arriba a la izquierda del jugador en el editor, el banquillo y los selectores. Solo los capitanes consultan estas marcas y sus detalles. Al haber titulares afectados, aparece «Consultar incidencias de jugadores». El modal incluye el jugador, motivo, observación, convocatoria, autor y fecha de caducidad. La imagen compartida del once y su fotografía histórica no incluyen incidencias.

La vigencia es de exactamente 168 horas desde el registro, no desde la fecha del partido. El editor retira las marcas al vencer sin recargar, y revisa las incidencias antes de publicar. La confirmación advierte cuando hay titulares con incidencias vigentes; un suplente no activa el aviso. El servidor exige confirmar los identificadores de las incidencias actuales y devuelve P0052 si aparecen otras entre la consulta y la publicación. Registrar y publicar usan el mismo bloqueo de club. El capitán puede continuar tras confirmar; no existe exclusión ni sanción automática.

El histórico se abre desde Inicio, las valoraciones y el editor. Conserva incidencias vigentes y archivadas en páginas de 100 registros. No se purgan al cumplir la semana ni al eliminar una convocatoria o ficha: conserva fotografías del nombre, convocatoria, zona horaria y autor. Eliminar el club elimina sus incidencias. RLS reserva las lecturas a capitanes activos y las escrituras pasan por RPC; la visibilidad configurable de las notas no concede acceso a incidencias.

Migración: `20261103000100_player_incidents.sql`. Aplicada al proyecto Supabase de ConvoSquad el 3 de noviembre de 2026. Los auxiliares de publicación anteriores permanecen en `private` sin permisos de ejecución para clientes. La vía de publicación antigua también impide publicar titulares afectados sin confirmación; requiere actualizar el cliente para mostrar el aviso.

Validación: pruebas de base de datos para privacidad, ventana de registro, fotografías, caducidad, publicación, confirmación renovada e histórico; pruebas unitarias para el límite exacto y la exclusión del banquillo; pruebas Chromium para registro sin perder notas, modal, publicación, consulta histórica, acceso por rol y caducidad con el editor abierto. La batería completa de base de datos conserva los mismos 45 fallos que HEAD antes de este cambio (activación, permisos, expectativas anteriores); se compararon ambas ejecuciones y no aparecen fallos nuevos.

## Corregir una incidencia por error

Los capitanes tienen una papelera en el histórico, en la consulta de incidencias del once y junto a cada incidencia en la valoración de jugadores. Antes de eliminar se muestran jugador, motivo y observación y se pide confirmación. Cancelar no modifica datos. Confirmar elimina la incidencia del histórico y retira su marca activa, sin cambiar notas ni perder valoraciones pendientes de guardar. Cualquier capitán activo del mismo club puede corregirla, aunque la registrase otro capitán, ya esté archivada o la convocatoria/ficha original se haya eliminado.

La migración `20261105000300_delete_player_incidents.sql`, aplicada en Supabase, añade `delete_player_incident(uuid)`. Las escrituras directas de clientes siguen prohibidas. El RPC exige autenticación y administración del club; usa el mismo bloqueo de club que registro/publicación y permite repetir una eliminación ya realizada sin afectar otras incidencias. El editor actualiza las marcas localmente sin recargar la alineación ni descartar su borrador. La confirmación dentro de la consulta usa el mismo modal, evitando apilar modales nativos.

Validación: 7 pruebas de base de datos de incidencias, 23 de interfaz relacionadas, 203 unitarias, TypeScript, lint y tipos generados correctos. Se cubren permisos, cancelación, retirada de avisos y de la obligación de confirmación al publicar, notas pendientes e incidencias históricas sin convocatoria/jugador original. La operación del servidor está disponible; la papelera nativa necesita una nueva compilación.

## Accesos directos

Los capitanes también pueden abrir «Registrar incidencia» desde Histórico de incidencias (eligiendo jugador) o la ficha de Plantilla (jugador preseleccionado). Ambos accesos mantienen el plazo de la última convocatoria finalizada, el aviso de siete días y la privacidad existentes. No cambian el historial, los votos ni las valoraciones de un jugador al abrir el formulario.
