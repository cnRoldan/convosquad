# Crónica del club: revisión de partidos de EA

Primera fase. En el historial, el capitán abre una convocatoria finalizada y pulsa **Revisar partidos de EA**. La app sugiere los partidos archivados para ese club dentro del intervalo de la convocatoria. También permite marcar partidos de hasta una hora antes o después. Las horas se muestran en la zona de la convocatoria y se comparan como instantes: no se corta la sesión a medianoche.

La selección inicial no guarda nada. Un capitán puede incluir, excluir y confirmar; una revisión vacía es distinta de una convocatoria aún no revisada. La siguiente visita muestra lo guardado. Un mismo partido archivado no puede pertenecer a dos convocatorias del mismo club; si dos capitanes editan a la vez, se pide revisar antes de volver a guardar. Las convocatorias en curso, canceladas o en borrador no se pueden revisar. Si no hay datos publicados por EA, no se rellenan ni se inventan resultados.

Las dos funciones de base de datos verifican el rol y el club. Sólo exponen el ID de la fila archivada, el horario, el tipo, el rival y el marcador disponible, no el JSON original ni los registros de jugadores. El emparejamiento no cambia la recogida ni las convocatorias. Se conservan los vínculos de revisiones archivadas cuando se desvincula el club de EA; las bajas de convocatoria o club limpian sus asociaciones.

Esta fase no redacta, no llama a servicios de IA ni envía mensajes. La siguiente fase puede calcular métricas de partidos confirmados, separar los modos y comparar con convocatorias anteriores sin mezclar convocados con quienes realmente jugaron.
