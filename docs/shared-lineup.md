# Forma tu 11: borradores compartidos con autoguardado

- Las pestañas son borradores del club, no del dispositivo. «+» crea otro a partir del campo que estás viendo, sin pedir nombre. Se conservan las alternativas anteriores.
- Para cambiar una alineación, pulsa «Editar borrador». Solo esa sesión puede escribir en ese borrador. Los demás capitanes pueden consultarlo, votar, esperar a que termine el editor o crear otro. El bloqueo es distinto del candado de posiciones en el campo.
- El editor envía al servidor cada cambio terminado sin un botón de guardar. «Terminar edición» espera la confirmación y libera el borrador. La app suelta la edición tras dos minutos sin cambios pendientes ni interacción. Si se cierra, pierde conexión o no consigue avisar, el servidor libera el bloqueo en un minuto sin renovación, así que el equipo no queda bloqueado indefinidamente. Los cambios no confirmados se distinguen de los ya guardados.
- Los votos al lado del candado no requieren que nadie envíe el borrador a revisión; también puede votar su autor. Editar y votar no generan avisos. Los jugadores solo ven el último once publicado.
- Publicar valida el bloqueo y la revisión que el capitán vio, y conserva la confirmación de incidencias y las indicaciones privadas. Publicar libera la edición. Las notificaciones antiguas de valoraciones pueden seguir abriendo el borrador al que apuntaban.

## Activación

Aplicar `20261218191500_lineup_autosave_leases.sql` antes de distribuir el cliente nuevo. Sustituye el diseño de un solo borrador que estaba preparado, pero no aplicado, en la rama 1.1.3. Netlify no modifica Supabase; antes de activar la migración la vista previa permite ver el nuevo editor en modo lectura.

Las versiones anteriores siguen trabajando con su flujo original en convocatorias que aún no hayan usado el nuevo editor. Una vez que se inicia la edición de una convocatoria con el nuevo flujo, las operaciones de escritura antiguas que podían saltarse el bloqueo se rechazan. La lectura del once publicado no cambia.
