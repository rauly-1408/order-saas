# NORA Connect

Centro de comunicación basado en el recorrido del cliente, no en una matriz de interruptores.

## Experiencia
- Resumen: próximos envíos, entregas confirmadas, errores, coste y asistencia confirmada.
- Recorrido: antes de la visita, durante la visita, después de la visita.
- Automatizaciones: evento, condiciones, demora, canal preferido, alternativa, plantilla y alcance por local.
- Bandeja de actividad: estado, motivo de omisión, reintentos y trazabilidad.
- Editor de mensajes con variables permitidas, vista previa móvil y envío de prueba a destinatario autorizado.
- Identidad visual NORA, componentes existentes, responsive, accesibilidad y estados vacíos.

## Eventos
Solicitud, confirmación, modificación, recordatorio, reconfirmación, cancelación, disponibilidad de lista de espera, visita completada, agradecimiento y reseña neutral. No solicitar reseñas únicamente a clientes satisfechos.

## Arquitectura
Reutilizar el correo existente y preferencias históricas. Introducir outbox transaccional, claves idempotentes por tenant/reserva/evento/versión, worker con reclamación atómica y reintentos acotados, registro de entrega y webhooks autenticados. Revalidar reserva y preferencias antes de enviar. Separar mensajes operativos y comerciales, respetar consentimiento y bajas. No exponer teléfonos ni emails completos en registros generales.
Canales SMS y WhatsApp solo habilitados con proveedor configurado, credenciales protegidas y plantillas aprobadas cuando proceda. Fallback solo tras fallo definitivo, no por ausencia de confirmación de lectura. Límites y presupuestos por tenant, sin envíos reales en pruebas.
Configuración por tenant con overrides por local; autorización y aislamiento en servidor. Horarios en zona del local, UTC para persistencia. Migración compatible con preferencias previas.

## Entregas
1. Preferencias email existentes y panel de recorrido.
2. Outbox, eventos, programación, historial y plantillas.
3. Proveedores SMS/WhatsApp, webhooks y presupuestos.
4. Métricas verificables, pruebas de concurrencia, aislamiento, accesibilidad y regresión.
No declarar funcional un canal simulado. No publicar sin validar migraciones y pruebas.

## Verificación del despacho por correo

La clave de envío a Resend distingue restaurante, local, reserva, evento y
versión para recordatorios, disponibilidad y cancelaciones. Los intentos
concurrentes se coordinan en PostgreSQL. Un reintento conserva la clave original. La cola de altas, confirmaciones y
cancelaciones se describe abajo.

Para verificar la concurrencia, aplica las migraciones a una base PostgreSQL
local en el esquema `connect_local`. Con `DATABASE_URL` apuntando a ese
esquema mediante `127.0.0.1`, ejecuta
`CONNECT_TEST_DATABASE=1 npm test -- reservationCommunication.integration`.
Las pruebas simulan el proveedor y solo crean registros temporales.

## Cola de correo de reservas

Alta, confirmación y cancelación guardan la intención de correo en la misma
transacción que la reserva cuando Resend está configurado. Los trabajos
guardan el alcance, el evento, su versión y el idioma. El envío vuelve a
consultar la reserva y las preferencias vigentes. La cola no guarda direcciones
de correo ni el contenido del mensaje.

Tras el commit se intenta el envío inmediato. El cron de recordatorios y el
cron de comunicaciones recuperan trabajos pendientes a las 09:00 y 21:00 UTC.
La API del segundo permite ejecutar el trabajador con mayor frecuencia mediante
un programador autorizado. El retraso mínimo para reintentar es de cinco minutos.
Se realizan hasta tres intentos dentro del plazo aplicable, con una clave
idempotente de Resend por correo. El proveedor puede aceptar un mensaje sin
confirmar su entrega.

Los recordatorios y los avisos de disponibilidad conservan sus flujos
existentes. Los canales SMS y WhatsApp y sus confirmaciones de entrega
requieren integración y configuración de proveedor.
