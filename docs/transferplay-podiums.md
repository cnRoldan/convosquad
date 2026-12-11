# Podios de TransferPlay

El podio sale de la sección de ganadores de la página pública del organizador,
una vez cerrado el torneo. No se deduce de clasificaciones de grupos, resultados
aislados ni del nombre del equipo. El enlace del ganador debe coincidir con
el perfil vinculado y el identificador de ese perfil con partidos verificados.

Cada sincronización puede volver a revisar un torneo de la edición vigente al
que le falte el podio. Solo añade la posición si coinciden los partidos y los
marcadores guardados. Las medallas ya verificadas y los marcadores nunca se
sobrescriben; los resultados ambiguos se aplazan.

Para activar en un entorno, desplegar primero el worker `collect-ea-history`
con el lector actualizado y luego aplicar la migración de podios. Los clientes
leen la posición desde el mismo dato que ya usa Palmarés.
