# Crónica pospartido con IA: contrato del piloto

- Programar el borrador para cinco horas después de `starts_at` y nunca antes de `ends_at`, en tiempo real (también si la convocatoria cruza medianoche). Si EA aún no ofrece partidos utilizables, dejar el análisis pendiente y reintentar dentro de una ventana acotada; no generar un texto vacío. Si la atribución es dudosa, pedir que un capitán la revise. No generar ni compartir nada por adelantado.
- Usar únicamente partidos válidos del archivo canónico, vinculados a la convocatoria revisada. Antes de automatizar el caso inequívoco, probar en staging su atribución por ventana temporal y exclusión mutua; no registrar una elección automática como confirmación humana.
- Comparar cada jugador con sus últimas convocatorias comparables: misma identidad archivada, modalidad y rol observado, no con la media de otros jugadores. Considerar minutos y cobertura de cada indicador. La falta de datos no implica cero. La primera aparición observada no prueba que sea un debut; para fichajes, pruebas y ayudas exigir identidad y rol verificados más minutos jugados, nunca solo disponibilidad.
- Una capa de cómputo prepara observaciones verificables. El modelo elige lo que merece destacarse y escribe dos o tres ideas conectadas: un cambio, un matiz y una cautela si corresponde. No usar texto fijo como sustituto silencioso. Evitar inferir causas, posiciones tácticas exactas o historias de vestuario.
- El proveedor recibe etiquetas temporales para los jugadores y agregados mínimos. El servidor sustituye etiquetas por nombres después, mantiene el crónica no editable en Prémium para capitanes y no lo envía por WhatsApp automáticamente.
- Pendiente de integrar: lectura canónica, registro de trabajos y borradores con clave única por convocatoria y revisión, generación en servidor, límite de gasto, publicación del borrador y evaluación de respuestas reales. Verificar que repetir la tarea no multiplica llamadas o costes y que dos capitanes no puedan publicar dos veces. Las referencias de salida son auditables, no una prueba automática de veracidad del texto.
- Antes de habilitar: pruebas ciegas con datos ficticios de mejora, empate estadístico, rol distinto, pocos minutos y cobertura incompleta; rechazar inferencias no sustentadas y comparar calidad frente al resumen de cifras. No se hicieron llamadas de pago ni se desplegó el piloto.

## Integración local propuesta para la siguiente versión

Implementada en código y probada con respuestas simuladas. El cron de staging
comprueba cada diez minutos; no intenta generar antes de cinco horas desde el
inicio, ni antes del final. Solo revisa convocatorias finalizadas recientes (36 horas), con Prémium.
Si hay candidatos cercanos fuera de la franja, o coincidencia con otra
convocatoria, espera a la selección del capitán. Una revisión de las últimas
36 horas puede habilitar una convocatoria que haya terminado hasta siete días antes. Confirmar los mismos partidos
no vuelve a invocar al proveedor. La selección manual, incluso vacía, manda.

El modelo fijo es `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. No usar AI Gateway de pago,
credenciales compartidas con un plan de pago ni otro modelo de respaldo.
El servidor limita el tamaño de entrada y salida y reserva como máximo 25
intentos diarios UTC. Solo el código 3036 de cuota pausa los intentos hasta el día siguiente; la saturación 3040 no se confunde con la cuota y no dispara otro modelo;
un fallo de red o de formato no dispara una cadena de reintentos. El plan Free
de Cloudflare es la barrera de facturación, no la variable de configuración.

En un proyecto de staging, verificar primero la cuenta dedicada Workers Free.
Configurar `CHRONICLE_AI_MODE=workers-free`, `CHRONICLE_CF_ACCOUNT_ID`,
`CHRONICLE_CF_TOKEN` de mínimo alcance y un `CHRONICLE_WORKER_SECRET` dedicado.
No introducir secretos en la app, el repositorio ni el SQL versionado. Aplicar
la migración pendiente de Crónica, desplegar la función y verificar con datos
ficticios. Solo entonces instalar el cron de staging en
`supabase/setup/chronicle-ai-cron.sql`, con su secreto y URL en Vault. Dejar
desactivado hasta comprobar la calidad real del modelo y el plan sin cobros.

La prueba contra la API real debe usar una cuenta Workers Free verificada y
datos ficticios sin identificadores. Llama 3.1 8B (el ID antiguo sin sufijos)
fue retirado de Workers AI. La vista pública de Gemma respondió con datos
ficticios. Con una consigna genérica repitió los porcentajes; al pedirle una
señal concreta que mereciera seguimiento, eligió 9 de 10 pases en 12 minutos
y propuso comprobar si se mantiene con más minutos. Es una muestra de
redacción, no prueba de calidad general ni de acceso por API en el plan
Free. El adaptador usa Chat Completions directo y no AI Gateway.

La comparación toma hasta cinco convocatorias por jugador, identidad EA,
modalidad y posición observada, buscando entre las 60 sesiones más recientes
dentro de los 60 días anteriores. Los textos privados guardan una huella de
las observaciones utilizadas. Una corrección relevante de EA impide mostrar
o publicar una lectura antigua aunque no cambien los IDs de partidos, sin
provocar otra llamada automática para esa misma selección.

## Lectura y publicación en el club

En Inicio, los capitanes de clubes Prémium ven «Crónica para capitanes»
cuando hay una crónica lista. No hay editor: el servidor copia literalmente
el titular y las observaciones que el capitán leyó, solo tras confirmar
«Publicar en el club». Los miembros activos del mismo club pueden leer la
última crónica publicada en Inicio. No se envían mensajes ni notificaciones
automáticas; un capitán puede abrir el texto publicado en WhatsApp.
Una revisión privada posterior no sustituye el texto ya publicado.

Para probar dos transacciones realmente simultáneas sin producción, instalar
`embedded-postgres@17.12.0-beta.19` en un directorio temporal fuera del repo.
Ejecutar `supabase/tests/chronicle-ai-job.test.mjs` con Node y
`CHRONICLE_EMBEDDED_PG` apuntando a su `dist/index.js`. La prueba inicia un
PostgreSQL desechable local en el puerto 56571, espera a observar el bloqueo
del segundo capitán y verifica que solo se publica una vez.

## Configuración de la IA

El menú lateral ofrece ajustes por club a los capitanes de clubes Prémium.
Se empieza en manual. En automático, al terminar la generación solo se
publica si el club sigue usando exactamente la versión de configuración que
se leyó al iniciar. Guardar durante una generación conserva el resultado
como privado. Activar automático no publica textos privados ya preparados.
La versión también evita que dos capitanes sobrescriban los ajustes sin aviso.

Las instrucciones están limitadas a 600 caracteres. Se añaden al mensaje de
usuario como preferencias de redacción, no al mensaje de sistema. No pedir
nombres, contactos ni enlaces. Un modelo puede equivocarse: el piloto con
el proveedor real sigue siendo un requisito antes de habilitar producción.

La ruta `/chronicle-preview` se habilita en Netlify solo en Deploy Previews.
Usa un ejemplo, guarda en este navegador y no llama a la IA ni a Supabase.

En Analista → Crónicas, los miembros activos del club ven hasta las veinte
publicadas más recientes, ordenadas por fecha de convocatoria. Las privadas
no entran en la lista y no se modifica ni se borra el archivo al consultarlo.
La vista previa de Netlify incluye un histórico ficticio para probar esta
navegación sin iniciar sesión ni usar datos del club.

## Piloto de la 1.1.3

El piloto no arranca ningún trabajo por defecto. Un administrador del servidor
debe habilitar cada club en `private.club_chronicle_rollout`, con fecha de inicio
explícita y `manual_only=true`. No se recuperan convocatorias anteriores a esa
fecha. La revisión manual se aplica también al guardar el resultado, incluso
si las preferencias del club permiten publicación automática.

La demostración web de Gemma no es el modelo fijado para la primera prueba
estructurada: su respuesta se cortó. La prueba ficticia con la API directa de
Llama 3.3 70B sí devolvió JSON completo y validado. No hay alternativa de pago
ni se programa el cron antes de verificar el piloto privado.


### Separar amistosos y Liga EA

Cada observación declara un modo; todas sus referencias deben pertenecer a ese
modo. El servidor añade su etiqueta y presenta los amistosos primero. Si el
modelo selecciona un dato de goles, el servidor calcula la cifra del jugador
para ese modo con cobertura completa de sus apariciones en la muestra; nunca
sustituye un dato ausente por cero. No se admiten totales de toda la convocatoria
en este contrato. El filtro de frases habituales no verifica por sí solo el
significado del texto libre: probar este contrato con el proveedor real y
mantener la publicación manual en el piloto.

Con las [tarifas publicadas de Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/),
una solicitud ilustrativa de 3.000 tokens de entrada y 500 de salida consume
unas 182 neuronas; 25 así consumirían aproximadamente 4.560 de las 10.000
diarias del plan Free. No es una medición ni una garantía de capacidad.

La validación tolera solo campos opcionales sin valor y la capitalización de
alias respaldados. No corrige prosa, cambia cifras ni guarda un borrador
inválido. Si falla, el worker registra una categoría sin datos del club:
forma, prosa, evidencia, atribución, comparación histórica o goles. No
reintenta automáticamente respuestas de contenido rechazadas.

## Contexto competitivo del rival

El generador consulta solo los amistosos del mismo conjunto revisado que usa el
trabajo en curso. Consulta como máximo seis partidos, sin tocar el archivo EA ni
la preferencia de publicación. La fase VPG dispone de un máximo de nueve
segundos y no requiere otra llamada al modelo.

- El nombre sirve para encontrar candidatos. La ficha de VPG debe publicar el
  mismo ID de club EA, sin dos fichas coincidentes. Para determinar división se
  exige un partido de liga oficial completado del equipo en los 28 días
  anteriores al amistoso, con temporada y comunidad. Si aparecen dos ligas o
  temporadas elegibles, o solo torneos/Zero, se omite la división. No se dice que
  un equipo sin ficha tenga un nivel bajo. Los dos grupos oficiales de
  Superliga España Impact Game se muestran por su nombre cuando coinciden
  sus identificadores de liga y comunidad. No se les asigna un escalón
  numérico ni se usan para ordenar niveles sin confirmación del organizador.
- El cronista puede usar el nivel para matizar el marcador, pero no para
  atribuir causas ni equiparar divisiones de distintas ligas. Los nombres,
  divisiones, temporadas y cifras comprobadas los añade el servidor, fuera de
  la prosa libre del modelo. El resto de la crónica sigue si VPG no responde.
- EA FC Stats Tracker es una señal distinta de VPG. Se pueden usar importaciones
  verificadas en la tabla privada `chronicle_tracker_elo` (ID EA y ficha del
  tracker vinculados por un operador, fecha de la observación original).
  Solo se usa un valor de hasta 14 días anterior al marcador registrado; el
  diferencial exige una observación del propio club del mismo día UTC y de
  la misma fuente. No se presenta el valor consultado hoy como si fuera de
  aquella noche. No se ha habilitado consulta automatizada al tracker ni se
  incluyen instantáneas de prueba en producción.

Para activar en una instancia, aplicar la migración
`20261218154318_chronicle_opponent_context.sql` y desplegar el Edge Function
`generate-chronicle`. Un deploy de Netlify por sí solo no activa el generador.
