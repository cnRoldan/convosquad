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
