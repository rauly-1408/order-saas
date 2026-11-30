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
