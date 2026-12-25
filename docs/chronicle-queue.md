# Capacidad de la cola

El límite global de 25 intentos al día no mide la velocidad de la cola.
El cron opcional actual hace una petición cada 10 minutos y una petición
procesa como máximo una convocatoria. Si 25 clubes se hacen elegibles a la
vez, la última reserva llegaría 4 horas después de la primera, sin contar
espera hasta el primer tick, demora de EA ni generación. Con intervalos de
1 o 2 minutos, ese desfase teórico bajaría a 24 o 48 minutos respectivamente.
Son estimaciones, no medidas de producción.

Antes de habilitar varios clubes, medir en staging el tiempo desde que hay
datos elegibles hasta la reserva, y desde la reserva hasta la crónica privada.
Empezar con un club y publicación manual. No cambiar el límite de intentos
ni activar un cron nuevo sin verificar el proveedor y el tiempo del trabajador.
Una convocatoria sin datos de jugadores no debe consumir un intento ni impedir
que avance otra; se vuelve a considerar cuando llegan los datos.

## Piloto de estadísticas avanzadas (solo Wabi Sabi)

El worker puede incorporar evidencia revisada de vídeo a un borrador de
crónica con `CHRONICLE_VIDEO_MODE=reviewed-pilot`. Antes de desplegar esa
opción, aplicar y comprobar en un entorno de pruebas la migración
`20261224091533_chronicle_read_reviewed_video.sql`. El RPC es de servicio,
exige un token de reserva vigente, selección/revisión idéntica y Prémium,
y limita los registros al club piloto y a amistosos del conjunto reservado.
No concede nuevos permisos al cliente.

El texto usa los datos finales y añade el descanso por separado. Los conflictos,
los catálogos desconocidos y los marcadores de vídeo finales que no coinciden con
EA se omiten. El baremo de partido completo no se aplica al descanso. Las
observaciones avanzadas son calculadas antes de guardar el borrador, no enviadas
al proveedor del modelo ni convertidas en una publicación automática. La
conclusión de progresión previa se conserva. Si falta el RPC o la lectura falla,
el flujo existente sigue funcionando con las fuentes EA.

La detección de canales y la ingesta/OCR de vídeos son una fase separada: esta
opción **no** las activa. La cola existente puede reclamar una convocatoria
antes de que termine el análisis de vídeo; antes de activar la ingesta hay que
coordinar la disponibilidad de las observaciones y la reserva de la crónica
(espera acotada o generación sin vídeo explícitamente indicada). El piloto no
reabre ni modifica crónicas publicadas, ni reemplaza borradores previos.
