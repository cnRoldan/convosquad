# Fechas y recordatorios de jugadores en prueba

La fecha es opcional, editable y se expresa en el calendario del club. Los capitanes con avisos activos reciben a partir de las 09:00 de ese día (hora del club) «🤔 Recuerda que hoy tienes a [nombre] de prueba». El trabajador existente de avisos vuelve a comprobar la fecha, el estado de la prueba, la capitanía y el dispositivo antes de reservar entregas. No se encolan avisos nuevos después de las 12:00; el push caduca en 15 minutos. El teléfono y las observaciones privadas no forman parte del aviso.

No se considera una confirmación de asistencia ni se altera la convocatoria. Una prueba archivada, incorporada, sin fecha o programada para otro día no genera el aviso. Hay un evento por prueba y fecha, con la misma política de no reenviar automáticamente respuestas ambiguas.

Implantación: aplicar la migración `schedule_club_trial_reminders`, desplegar la función existente `send-reminders` con su misma guardia y cron, y publicar el cliente. No se necesita un cron nuevo. Los clientes anteriores conservan la fecha al editar por medio del RPC anterior; para editar la fecha hace falta el nuevo cliente.
