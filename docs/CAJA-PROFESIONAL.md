# Caja profesional

## Auditoría y alcance

| Área | Estado de partida | Cambio |
| --- | --- | --- |
| Locales y cajas | Una sesión por local. Control de apertura en la interfaz. | Caja principal histórica y cajas adicionales por local. La API exige una sesión abierta para cobros presenciales. |
| Turnos | Cierres X/Z y bloqueo de escritura. Los importes se calculaban antes del bloqueo. | Cálculo del arqueo dentro de la misma transacción que el cierre. Cada turno conserva el fondo, lo contado, el descuadre, la nota y el responsable. |
| Cobro y rectificación | Efectivo, datáfono, Bizum y mixto. Anulación con devolución de todo el pago. | Cobro vinculado a jornada e identidad. Identificador persistente en mostrador y pagos de mesa. Devoluciones presenciales por método y saldo, retiros con motivo y protección de los turnos cerrados. |
| Recuento | El teclado de billetes y monedas sumaba el total en el cliente. | El servidor valida y conserva las denominaciones. Arqueo ciego elegible al abrir y obligatorio sin acceso a recaudación. |
| Histórico | Últimos cierres, impresión X/Z y reapertura vinculada. | Histórico paginado, filtros, detalle de retiros y devoluciones, CSV e impresión reutilizada. |
| Hardware | Impresora de recibos del local. | Cajón opcional asociado a una caja adicional. La orden manual se dirige a la impresora asignada. |

## Operación

- El gerente crea las cajas adicionales desde **Caja → Añadir caja**. El operador elige el local y la caja antes de abrir, cobrar en mostrador o anotar caja. La caja **Principal** conserva las jornadas anteriores y recibe cobros de Mesas y Pedidos que carecen de selector de caja.
- El arqueo ciego oculta el efectivo esperado en la jornada antes de confirmar y desactiva el informe parcial de esa jornada. Si hay un descuadre, se exige una observación. Los empleados con acceso a recaudación pueden consultar las cifras tras el cierre.
- El arqueo calcula efectivo esperado como fondo + efectivo cobrado + entradas − salidas − devoluciones en efectivo. El informe separa bruto por método, devoluciones, esperado, contado y diferencia.
- Para devoluciones presenciales, Caja registra el efectivo entregado o la devolución confirmada desde el datáfono o Bizum. Para pagos mixtos, valida cada parte por separado. Los pagos procesados por pasarela siguen su flujo original. La numeración fiscal y los documentos emitidos se conservan. Para facturación activa, cada devolución emite una rectificativa por diferencias vinculada a su registro en la misma transacción. La base y la cuota se calculan por diferencia acumulada para recuperar todos los céntimos de la factura al devolver el total. Caja exige una factura original y bloquea devoluciones con propina pendiente de separar o con configuración fiscal distinta a la original.
- El histórico filtra por fecha de cierre en la zona horaria del negocio, local, caja y empleado. Exporta hasta 2000 jornadas por intervalo. Reabrir conserva el cierre y crea una sesión vinculada.
- Las cajas adicionales usan el botón de cajón con la impresora asociada. El pulso automático al cobrar solo se conserva en la caja principal. La cola de impresión utiliza el agente instalado en el local.

## Archivos y migraciones

- `prisma/schema.prisma` y migraciones `20261130120000_professional_cash`, `20261130121000_cash_register_drawer` y `20261130122000_cash_refund_rectifications`. Crean las cajas y devoluciones, añaden las referencias de sesión, identificadores de reintento, recuentos y el vínculo con la impresora. Los registros históricos de la caja principal siguen identificados por caja nula en su local. La última migración conserva la unicidad histórica de factura por pedido y tipo mediante un índice parcial y establece la unicidad de cada rectificativa por devolución. No actualiza los registros fiscales existentes.
- `src/app/api/admin/[tenant]/caja/` y `src/app/api/orders/status/[orderId]/route.ts`. Control de sesión, cobros, histórico, movimientos, devoluciones, permisos y validación de ámbito.
- `src/app/lib/cashRegister.ts`, `cashSession.ts`, `cashCount.ts`, `createOrder.ts`, `cancelOrder.ts`, `tables.ts`, `tableActions.ts`, `printing.ts` y `verifactu.ts`. Bloqueos, cálculo de caja, reintentos, cobros y reutilización de impresión.
- `src/app/admin/[tenant]/(panel)/caja/`, `NewOrder.tsx` y `outbox.ts`. Selector, apertura, recuento, devoluciones, histórico y reintentos.
- `scripts/test-cash-integration.mjs`. Prueba reproducible con un restaurante de pruebas nuevo en PostgreSQL y aplicación locales.

## Validación local

Aplica las migraciones con `npx prisma migrate deploy` sobre una base de pruebas y arranca Next.js en el puerto 3025 con esa base. Después ejecuta `node scripts/test-cash-integration.mjs` con la misma `DATABASE_URL`. El script exige un destino local y usa un restaurante de pruebas propio. Ejecuta también `npm test`, `npm run typecheck`, `npm run lint` y `npm run build`.

Cubre aperturas simultáneas, reintentos, pago mixto, retiros, devoluciones parciales y completas concurrentes, arqueos positivos y negativos, cierre ciego, cambio de turno, concurrencia entre movimiento y cierre, PIN, permisos, aislamiento, informe histórico, exportación, reapertura el pulso del cajón en la cola de impresión y las rectificativas parciales encadenadas en modo local sin envío a la AEAT.

La prueba física del cajón y la validación del envío de rectificativas con un certificado de la AEAT de pruebas quedan pendientes. La publicación debe coordinarse con la rama fiscal para evitar que procesos de la versión anterior gestionen pedidos con varias rectificativas. La rama se basa en el PR de empleados #285 para mantener separados los cambios de Facturas y Tickets.
