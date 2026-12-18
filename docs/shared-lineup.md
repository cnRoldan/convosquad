# Forma tu 11: borrador compartido

- Cada convocatoria tiene un espacio de trabajo para sus capitanes. Guardarlo no avisa a nadie. **Pedir revisión** guarda esa revisión y reutiliza el canal de notificaciones a capitanes (no al autor ni a los jugadores).
- El once que reciben los jugadores sigue siendo una copia independiente. **Publicar alineación** comprueba la revisión exacta y conserva la confirmación de incidencias. Las indicaciones privadas se publican junto con el once, no al guardarlo.
- El editor combina cambios independientes. Si los dos capitanes editan la misma posición de forma incompatible, mantiene los cambios locales a la vista hasta que el capitán elija recargar o conservar su versión.
- Para una convocatoria que ya tenía borradores con nombre, se muestra el actualizado más recientemente (desempate por orden de creación). Se fija como borrador compartido en el primer guardado o publicación. Las otras propuestas se conservan; no se borran ni se publican automáticamente.
- Las notificaciones anteriores pueden seguir abriendo la convocatoria. El nuevo editor abre el borrador compartido, nunca cambia de borrador debido al enlace.

## Activación

Aplicar `20261218190000_shared_lineup.sql` antes de distribuir el cliente nuevo. El export de Netlify no modifica Supabase. Hasta aplicar la migración la vista previa muestra el diseño en solo lectura y avisa de que el editor compartido no está disponible en ese servidor, sin usar los endpoints antiguos para escribir. No hay cambios en la vista de jugadores, en las cuotas de generación ni en Prémium.

Los clientes anteriores siguen pudiendo trabajar en convocatorias que aún no se hayan incorporado al nuevo editor. Cuando una convocatoria tiene un borrador compartido fijado, el servidor no permite crear alternativas ni publicar desde un cliente que no confirme la revisión exacta. La lectura del once publicado sigue funcionando.
