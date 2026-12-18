# Forma tu 11: borradores compartidos con autoguardado

- Las pestañas son borradores del club, no del dispositivo. «+» crea otro a partir del campo que estás viendo, sin pedir nombre. Se conservan las alternativas anteriores.
- Para cambiar una alineación, pulsa «Editar borrador». Solo esa sesión puede escribir en ese borrador. Los demás capitanes pueden consultarlo, votar, esperar a que termine el editor o crear otro. El bloqueo es distinto del candado de posiciones en el campo.
- El editor envía al servidor cada cambio terminado sin un botón de guardar. «Terminar edición» espera la confirmación y libera el borrador. La app suelta la edición tras dos minutos sin cambios pendientes ni interacción. Si se cierra, pierde conexión o no consigue avisar, el servidor libera el bloqueo en un minuto sin renovación, así que el equipo no queda bloqueado indefinidamente. Los cambios no confirmados se distinguen de los ya guardados.
- Los votos al lado del candado no requieren que nadie envíe el borrador a revisión; también puede votar su autor. Editar y votar no generan avisos. Los jugadores solo ven el último once publicado.
- Publicar valida el bloqueo y la revisión que el capitán vio, y conserva la confirmación de incidencias y las indicaciones privadas. Publicar libera la edición. Las notificaciones antiguas de valoraciones pueden seguir abriendo el borrador al que apuntaban.

## Activación

Aplicar `20261218191500_lineup_autosave_leases.sql` antes de distribuir el cliente nuevo. Sustituye el diseño de un solo borrador que estaba preparado, pero no aplicado, en la rama 1.1.3. Netlify no modifica Supabase; antes de activar la migración la vista previa permite ver el nuevo editor en modo lectura.

Los borradores nuevos, los votos y las indicaciones pendientes viven en tablas privadas independientes. El cliente anterior conserva sus propias alternativas y sus operaciones de edición, borrado y publicación, incluso en la misma convocatoria. La versión nueva lista esas alternativas como «Anterior» y permite copiarlas para editar sin tocar el original. Los votos antiguos siguen en el original; no se trasladan a la copia.

Ambos clientes publican al mismo once oficial. El nuevo editor pide revisar otra vez si cambió el registro oficial desde que el capitán abrió la confirmación. El editor no cambia la sesión, las preferencias locales ni el aviso de actualización. No actives el aviso obligatorio antes de verificar que la versión exigida ya se puede instalar en la tienda.
