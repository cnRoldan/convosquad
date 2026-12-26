# Convocatorias y disponibilidad — Fase 4

## Funcionalidades

Administradores: Crear convocatoria desde Inicio o Convocatoria. La fecha inicial es hoy en la zona horaria del club; fecha y hora son editables (hora inicial 21:50). El formulario valida calendario y horario local, incluidos cambios de horario: rechaza horas inexistentes o ambiguas. La convocatoria se crea abierta tras confirmación.

Se reutiliza el RPC `create_call_up`: copia únicamente la plantilla oficial activa con EA ID, dorsal, categoría, orden y vínculo de cuenta vigente. Todos empiezan Sin responder. Copia PRUEBAS activas como información y no crea AYUDAS. Editar la plantilla no cambia automáticamente las convocatorias; existe una actualización explícita para las de hoy o futuras.

La convocatoria muestra seis categorías, estados y cuatro contadores. PRUEBAS/AYUDAS no cuentan. Los usuarios vinculados responden Disponible, No disponible o Backup con un toque mientras la convocatoria siga activa, hasta `ends_at`. Después del cierre de votación solo pueden cambiar a No disponible o Backup, tanto desde la app como desde las acciones de una notificación. Disponible vuelve a estar permitido si un capitán reabre la votación y su plazo. Se mantienen los 30 segundos entre cambios, la vinculación y la pertenencia al club. Disponible no significa seleccionado para el once. Fichas sin cuenta quedan Sin responder. Ni administradores pueden responder por otro usuario.

Los administradores pueden editar fecha/hora, abrir, cerrar o cancelar con confirmación, filtrar Pendientes y gestionar AYUDAS. La restricción existente `(club_id, local_date)` impide duplicados tanto al crear como al editar, incluso si la convocatoria anterior está cancelada. Cerrar/cancelar conserva los datos. **Reanudar con plantilla actual** actualiza una cancelada y la abre en una sola operación; abrir una cerrada conserva sus snapshots. Las fechas pasadas no pueden abrirse desde la interfaz. AYUDAS solo se modifica en borrador/abierta, conforme a los permisos existentes.

## Actualizar la plantilla de una convocatoria

En **Administrar convocatoria → Actualizar plantilla de convocatoria** se pueden incorporar los cambios actuales sin esperar al día siguiente ni cancelar. Solo está disponible en borrador/abierta y con fecha local de hoy o futura. En una cancelada, **Reanudar con plantilla actual** realiza ambas operaciones juntas. Los iconos disponen de margen superior y separación entre el texto y las acciones.

Ambas acciones piden confirmación y utilizan `refresh_call_up_roster` con autorización del capitán en servidor y bloqueo del club/convocatoria. Copian categoría, orden, dorsal, ID de EA, cuentas y PRUEBAS activas. Se mantienen el identificador de convocatoria, su fecha/hora, las AYUDAS y las respuestas de las fichas que continúan con la misma cuenta. Los nuevos comienzan Sin responder; los jugadores retirados y las pruebas no activas se excluyen de esa convocatoria. Si cambia la cuenta asociada a una ficha, su respuesta se reinicia para no atribuir una respuesta ajena. Las fotografías de otras convocatorias permanecen intactas. No se permite actualizar directamente una cerrada ni una de días anteriores.

Para activar estas dos acciones aplica una sola vez **`supabase/migrations/20261015210000_refresh_call_up_roster.sql`**, después de las migraciones anteriores, en SQL Editor. No repitas el setup inicial. El archivo solo crea el RPC y sus permisos; no modifica datos hasta que un capitán confirme una actualización. No se ha ejecutado SQL remoto durante este desarrollo. No se necesitan variables nuevas ni cambios de Auth.

Ejemplo: si `manoliko91` pasó de centrocampista a atacante, actualiza la plantilla de la convocatoria abierta. Aparecerá en ATACANTES conservando su disponibilidad. No hace falta crear otra convocatoria para ese día.

El historial está en Inicio → Historial de convocatorias o en el icono de historial de Convocatoria. Devuelve las diez convocatorias con fecha local anterior a hoy más recientes (todos los estados), ordenadas por inicio descendente. Las de hoy/futuras se consultan desde Convocatoria; las cerradas/canceladas solo las ve un administrador. No se borran las restantes del historial: el listado se limita a diez. Consultar una fotografía anterior no modifica nada. La edición explícita de su fecha/estado por un administrador usa el mismo RPC existente y conserva los snapshots.

La demo permanece separada y no escribe datos. Autenticación y gestión de plantilla no se han modificado.

## Migración manual

El repositorio contiene cinco migraciones previas y una nueva incremental:

`supabase/migrations/20261014180000_call_up_availability.sql`

No se ha comprobado el registro de migraciones del proyecto remoto ni ejecutado SQL remoto: no hay una sesión administradora disponible. Confirma que las cinco anteriores, incluida la de categorías, ya están aplicadas. No repitas las migraciones ni el script inicial.

1. Revisa la PR y conserva una copia de seguridad antes de cambiar el esquema.
2. En Supabase → SQL Editor abre una consulta nueva y pega **solo** el archivo incremental completo. Incluye BEGIN/COMMIT y debe aplicarse una vez, después de las cinco migraciones anteriores.
3. La migración ajusta la política de lectura de `call_ups`, añade el RPC de historial con autorización administrativa, restringe el RPC de respuesta a los tres estados elegibles y publica las cuatro tablas de convocatorias en `supabase_realtime`. No elimina filas, reconstruye fotografías ni cambia migraciones originales.
4. Comprueba en Supabase la publicación/Realtime de `call_ups`, `call_up_players`, `call_up_trials` y `call_up_aids`, y que RLS sigue activo. Si la publicación ya existe, se conserva y solo se añaden las tablas que falten; si publica todas las tablas, no se amplía.
5. Despliega la versión de la PR en Netlify tras aplicar la migración. No hay variables nuevas: usa las dos variables públicas Supabase existentes durante la build. No se necesitan cambios de Auth, SMTP ni callbacks para estas funciones.

La nueva política protege también las convocatorias pasadas que continúen abiertas. Las políticas de jugadores, pruebas y ayudas de una convocatoria siguen la lectura de su padre, por lo que un jugador normal tampoco puede acceder a sus snapshots por consulta directa. RLS limita los eventos UPDATE de Realtime a filas accesibles; las respuestas solo se escriben mediante RPC.

## Realtime y recuperación

La app escucha INSERT/UPDATE de convocatorias y respuestas filtrados por club; no aplica al estado local el payload recibido. Ante eventos vuelve a leer los datos con la sesión y RLS actuales. Agrupa ráfagas, recupera datos al suscribirse y reconectar y elimina canales/timers al salir o cambiar usuario/club. Recarga al recuperar red, foco web o actividad móvil y tiene un sondeo de recuperación cada 30 segundos y botón manual. También recupera al cambiar el día local o perder acceso a una convocatoria cerrada.

Los cambios INSERT/UPDATE de AYUDAS disparan lectura. Su borrado se recupera inmediatamente para quien lo realiza y por el sondeo/actualización manual en otras sesiones: no se usa una suscripción global a DELETE, ya que Supabase no permite filtrarlo de la misma forma. Las PRUEBAS conservan su snapshot salvo actualización explícita de una convocatoria vigente. El RPC de actualización también modifica `call_ups.updated_at`, para que los clientes vuelvan a consultar incluso cuando se retiren filas.

Que aparezca «Actualización en directo» indica que el canal está suscrito; no certifica por sí solo que lleguen eventos del proyecto. Si falla, la interfaz avisa y conserva la recuperación periódica. **Realtime en producción queda pendiente de una prueba con dos sesiones reales.** No se han creado cuentas ni modificado datos remotos durante el desarrollo.

## Prueba en Netlify con dos sesiones reales

1. Abre la URL real del Deploy Preview si está habilitado o del sitio publicado tras aprobar/fusionar/desplegar la PR. Comprueba el commit en Netlify → Deploys y aplica primero la migración incremental. No se publica ni fusiona automáticamente desde Codex.
2. Usa dos perfiles de Chrome (o uno normal y otro incógnito): administrador del club y jugador miembro con ficha vinculada. Inicia sesión con cuentas existentes y selecciona el mismo club. Estas acciones sí escriben datos reales cuando las ejecutas tú; utiliza un club de pruebas.
3. Crea una convocatoria para hoy con un horario editable. Comprueba las seis categorías, exclusión de inactivos, fotografía de PRUEBAS, AYUDAS vacías y todos Sin responder. Intenta crear otra para la misma fecha: debe mostrar el error de duplicado sin cambios parciales.
4. Mantén Convocatoria abierta en ambas sesiones. Desde el jugador pulsa Disponible, No disponible y Backup. La otra sesión debe actualizar fila y contadores sin recargar manualmente. No debe haber controles para responder por otro jugador ni para fichas sin cuenta. Comprobar solo un canal suscrito no basta.
5. Interrumpe temporalmente la red del segundo navegador, cambia una respuesta en el primero y restablece la conexión. Debe recuperar la respuesta. Prueba también volver a la pestaña, actualización manual y cierre de sesión/cambio de club sin arrastrar datos anteriores.
6. Como administrador, modifica fecha y hora, prueba conflicto con otro día ocupado y revisa Pendientes. Cierra/cancela: la sesión de jugador pierde acceso y el servidor rechaza nuevas respuestas. Si el evento de cierre queda oculto por RLS, la recuperación periódica detecta el cambio; puedes usar Actualizar. Reabre una convocatoria de hoy/futura para volver a responder.
7. Añade/edita/ordena/quita AYUDAS y comprueba que no afectan contadores ni crean fichas. Cierra y verifica que se conserva su contenido.
8. Consulta el historial con el administrador y confirma diez días anteriores como máximo. El jugador no debe ver su enlace y la ruta `/call-up-history` debe devolver a Inicio. Los históricos, incluso abiertos, deben quedar ocultos para el jugador. Cambia la plantilla y comprueba que las fotografías anteriores siguen iguales.
9. Prueba con otro club y confirma que ninguna convocatoria, respuesta ni ayuda se mezcla. Registra el resultado de eventos/reconexión en dos sesiones reales antes de declarar validado Realtime en producción.

## Verificaciones locales

Pruebas SQL sobre PostgreSQL/PGlite: creación/snapshots, exclusión de inactivos, unicidad por día local, edición y conflictos, tres respuestas propias, denegación de respuestas ajenas/directas, cierre/cancelación/reapertura, historial limitado y privado, aislamiento multiclub, conservación de fotografías/respuestas/pruebas/ayudas y publicación con RLS.

Pruebas unitarias: fecha/hora por zona, medianoche y DST, contadores, errores en español, lectura inicial y al suscribirse, ráfagas, reconexión, descarte de canales antiguos, sondeo, recuperación y limpieza al desmontar. No sustituyen la validación del servidor Realtime alojado ni una prueba en dispositivos nativos.

La comprobación de Chromium utiliza dos sesiones completamente simuladas y transporte Supabase HTTP/WebSocket interceptado en local: valida respuesta de un toque visible en la otra sesión mediante el protocolo Realtime, contadores, pendientes, edición horaria, cierre, pérdida de acceso, permisos de historial y fecha inicial. No contacta con Supabase remoto y no demuestra Realtime de producción.


## Recuperar el historial cuando la API no encuentra su función

Si la llamada al historial devuelve `PGRST202` para `list_call_up_history(p_club_id)`, la API no encuentra la función en su catálogo. Puede faltar la función en la base de datos desplegada o estar desactualizado el catálogo de la API.

Desde Supabase → SQL Editor, ejecutar únicamente `supabase/migrations/20261016180000_restore_call_up_history.sql` para esta corrección, con las migraciones anteriores ya aplicadas. Crea o reemplaza la función, restaura sus permisos y solicita refrescar el catálogo PostgREST. No modifica convocatorias, plantillas ni votos, y no requiere repetir las migraciones iniciales. Es segura si la función ya existe con la firma original.

Volver a pulsar **Actualizar historial** con una cuenta de capitán. Si no hay convocatorias de días anteriores en la zona horaria del club, debe aparecer el historial vacío. Los jugadores normales y miembros de otros clubes continúan sin acceso; se conservan el límite de diez y los datos históricos.


Al consultar una convocatoria del historial, la pantalla indica **Convocatoria histórica** y muestra arriba a la izquierda **Volver a la convocatoria actual**. Este botón limpia la selección histórica sin pasar por otra pestaña. La vista histórica no muestra administración, creación, accesos a historial/actualización, selector de convocatorias ni controles para votar o editar AYUDAS; conserva jugadores, estados y anotaciones para consulta. Las convocatorias de días anteriores abiertas desde un enlace directo también se presentan sin controles de edición.


## Añadir PRUEBAS desde la convocatoria

Los capitanes pueden escribir un nombre libre y pulsar **Añadir prueba** en la sección PRUEBAS de una convocatoria abierta o en borrador del día actual o posterior. La operación guarda la prueba activa en el club y su copia en esa convocatoria dentro de una sola transacción. Las siguientes convocatorias incluyen esa prueba; las anteriores conservan sus datos. No crea fichas oficiales, cuentas ni vínculos a usuarios, aunque el nombre coincida con un ID registrado. No añade votos ni destinatarios push.

Aplicar manualmente `20261016190000_add_call_up_trial.sql` después de las migraciones anteriores. No se ejecuta automáticamente. La función comprueba permisos de capitán y protege convocatorias cerradas, canceladas y antiguas. RLS sigue habilitado y las copias no admiten escritura directa del cliente.

Por compatibilidad con los datos y RPC anteriores se conserva la columna interna `ea_id` de pruebas para almacenar el nombre libre, sin validarlo ni vincularlo como identidad EA. La interfaz de pruebas muestra nombre y observaciones, sin dorsal, EA ID o conversión automática a ficha oficial. Los campos históricos existentes no se eliminan; los nuevos registros e importaciones de la app dejan dorsal y posición vacíos.


## Reiniciar una convocatoria

**Administrar convocatoria → Reiniciar convocatoria** muestra una confirmación: «¿Estás seguro de que deseas reiniciar la convocatoria? Los votos anteriores se eliminarán». Si se confirma, la operación actualiza jugadores y PRUEBAS desde la plantilla activa, borra los votos y sus tiempos de respuesta, conserva las AYUDAS, fecha y hora, y deja la convocatoria abierta. Conserva el mismo registro y la regla de una convocatoria por día. Las convocatorias de días anteriores no admiten reinicios y no se modifican.

La migración incremental `20261016200000_restart_call_up.sql` añade esta operación atómica, solo para capitanes. Aplicarla después de las anteriores; no se ejecuta remotamente desde el repositorio. La versión esperada evita que una doble confirmación con datos antiguos reinicie dos veces. El nuevo evento de publicación conserva las reglas de destinatarios: sin categoría BACKUPS, PRUEBAS o AYUDAS. El emisor proporciona las tres acciones de voto a los jugadores registrados elegibles. No se puede retirar un aviso que ya haya sido enviado o reservado; se omiten los avisos anteriores que sigan pendientes en la cola. La recepción y las acciones en el móvil siguen requiriendo validación física con la nueva APK y emisor.


Los paneles de las seis categorías, PRUEBAS, AYUDAS y administración empiezan cerrados cada vez que se entra en Convocatoria. Se abren con su cabecera y conservan la elección mientras se consulta la pantalla. Los contadores y los botones propios para responder permanecen accesibles sin desplegar la ficha. Las flechas usan un icono vectorial centrado para mantener la alineación con cabeceras de una o dos líneas.


## Retirar PRUEBAS/AYUDAS y teléfonos privados

Los capitanes pueden quitar una PRUEBA de una convocatoria mediante su papelera y confirmación. Se conserva su ficha activa en el club para otros días y se registra una exclusión para que actualizar plantilla o reiniciar esa misma convocatoria no la vuelva a incorporar. Las AYUDAS conservan su papelera con confirmación. No se modifica ninguna convocatoria anterior ni se elimina una cuenta.

Al añadir una PRUEBA o AYUDA se puede indicar un teléfono opcional con prefijo internacional (por ejemplo, +34). Los capitanes pueden editarlo, vaciarlo o abrir WhatsApp desde esa fila; no se envían mensajes automáticamente. El teléfono de una PRUEBA se conserva también para las siguientes convocatorias, con una copia privada por convocatoria que no cambia al editar el contacto en otra. Los teléfonos de AYUDAS pertenecen exclusivamente a su convocatoria y desaparecen al eliminar esa ayuda.

Aplicar manualmente `20261016210000_call_up_contacts_and_trial_removal.sql` después de las anteriores. Añade tablas separadas de contactos con RLS de lectura exclusiva para capitanes del club, sin escritura directa del cliente; las RPC comprueban club, rol, convocatoria y formato. Las altas con contacto son atómicas. No se añaden teléfonos a los campos públicos de nombres, observaciones, fotos de plantilla, eventos push ni a Realtime. Los jugadores normales no consultan contactos desde la app y tampoco pueden leerlos mediante la API. Las convocatorias históricas son de consulta.

> **Actualización:** La disponibilidad de pruebas y ayudas se documenta en [Disponibilidad de pruebas y ayudas](call-up-guest-availability.md). Las menciones anteriores a que no cuentan describen el comportamiento previo a esa migración.
