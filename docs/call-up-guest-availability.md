# Disponibilidad de pruebas y ayudas en una convocatoria

En **Convocatoria → Pruebas / Ayudas**, solo los capitanes ven un interruptor por persona. Al encenderlo suma uno a **Disponibles** y **Todos**. Al apagarlo se retira el voto, no se añade una ausencia ni un pendiente. El filtro de disponibles incluye también esas pruebas y ayudas. Los miembros pueden consultar las confirmaciones, pero no cambiarlas.

Cuando una prueba o ayuda ya existe en **Plantilla**, abre la convocatoria de la fecha que corresponda (puede ser futura o estar en borrador) y pulsa **Añadir prueba/ayuda desde Plantilla**. No se duplica la ficha ni se confirma automáticamente en esa ni en otras fechas. Si aún no existe la convocatoria futura, créala primero. Las ayudas incorporadas desde la plantilla reutilizan su identidad; las pruebas conservan sus notas y contacto en las tablas privadas de siempre.

Los capitanes pueden confirmar a invitados hasta que termine la convocatoria, aunque haya cerrado la votación de jugadores. Esto no reabre la votación normal. Los votos de invitados se conservan al actualizar la plantilla, pero se eliminan al cambiar el día de la convocatoria, reiniciarla o quitar al invitado de esa convocatoria. Las convocatorias terminadas o canceladas no admiten cambios de disponibilidad. No se crean cuentas ni se envían avisos, ni se alteran las respuestas de los jugadores o el once.

## Despliegue

1. Aplicar la migración incremental `20261129130551_call_up_guest_availability.sql` antes de desplegar el cliente. No reedita los votos históricos ni requiere variables nuevas.
2. La tabla de disponibilidad es de solo lectura para miembros con acceso a la convocatoria y queda aislada por club. Solo las funciones autorizadas permiten confirmar o retirar un voto. La publicación Realtime usa el filtro de club y los clientes vuelven a leer con RLS.
3. Validar en un club de pruebas con un capitán y un jugador: añadir desde Plantilla una prueba recién creada a una convocatoria previa, confirmar una ayuda en una fecha futura, comprobar los filtros y retirar una confirmación. Validar que no cambia otra convocatoria ni se crea ningún destinatario de notificaciones.
