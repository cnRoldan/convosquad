# Piloto web de Analista

La pestaña queda «En desarrollo» por defecto. El piloto incluye preguntas libres y sugeridas, resumen de los últimos cinco partidos, comparación entre dos tandas de cinco partidos con marcador **del mismo modo EA** y clasificaciones por goles, asistencias, pases completados o entradas con éxito. Los marcadores administrativos de EA conservan su significado de archivo; si falta un marcador no se convierte en empate. Una comparación sin diez marcadores comparables no produce conclusión. Los datos no se mezclan entre clubes. Esta versión no compara convocatorias, fichajes ni estadísticas que el flujo no soporta, como posesión.

## Componentes

- La Edge Function `club-analyst` verifica la sesión de Supabase y la pertenencia activa al club permitido. Lee exclusivamente el RPC ya existente de histórico con el JWT de la persona. El modelo no obtiene acceso a Supabase, herramientas, la web ni los datos del equipo.
- Una única llamada a GPT‑6 Luna interpreta la pregunta en una lista cerrada de intenciones. Enviamos únicamente la pregunta (máx. 400 caracteres), la posible intención previa y las instrucciones. La respuesta al jugador se construye con resultados calculados y contextualizados por ConvoSquad. La conversación se mantiene solo en memoria de la pantalla y el aviso pide no incluir datos personales. La petición al proveedor usa `store: false`; eso no representa una garantía de retención cero por parte del proveedor.
- Antes de cada llamada de IA, un RPC exclusivo del rol de servicio reserva un cupo de forma atómica: 20 al día por miembro y club, 1.500 al mes por club y 1.800 al mes para el piloto completo, en UTC. No se repiten llamadas al proveedor automáticamente y una respuesta fallida consume la reserva. Se guarda el contador, no el contenido. El límite de salida son 650 tokens, incluyendo razonamiento. Los cupos limitan llamadas, no son una garantía de un importe en euros; verificar tarifas, consumo real y configuración de la cuenta antes de ampliar.
- No hay pantallas de pago ni cambios de plan, compra de créditos, uso de TestFlight o acceso nativo en este piloto.

## Activación (no forma parte de este cambio de código)

1. Preparar un proyecto API dedicado, confirmar su acceso a GPT‑6 Luna y comprobar los créditos o presupuesto acordado. Mantener el auto-recargo desactivado durante el piloto. Guardar la clave del proyecto **solo** como secreto Edge `ANALYST_OPENAI_API_KEY`; nunca en variables `EXPO_PUBLIC_*`, repositorio o chat.
2. Aplicar la migración de límites, verificar los permisos, y desplegar `club-analyst` con `ANALYST_PILOT_ENABLED` desactivado. Publicar la web solo después de comprobar el estado de mantenimiento. Usar una lista de IDs separada por comas en `ANALYST_PILOT_CLUB_IDS` y empezar solo con WABI SABI.
3. Activar `ANALYST_PILOT_ENABLED=true` únicamente tras aprobar el piloto y configurar el secreto. Hacer una consulta real controlada y comprobar su coste en el proyecto API. Verificar respuesta del miembro, ausencia de acceso desde otros clubes y bloqueo sin gasto al agotar cuota. Para desactivar, quitar ese valor o revocar la clave del proyecto.
