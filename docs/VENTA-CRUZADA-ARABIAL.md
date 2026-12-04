# Venta cruzada en la web de Estafetén Arabial

Qamarero sirve como referencia de mercado para evaluar si carta, comandas, cocina y cobro funcionan como un solo flujo. Norapp ya conecta esos pasos. La primera mejora se concentra en añadir una bebida desde el resumen con un toque y conciliar lo vendido con pedidos pagados de prueba. [TPV de Qamarero](https://www.qamarero.com/tpv/) · [Carta digital de Qamarero](https://www.qamarero.com/carta-digital/)

## Auditoría de Norapp

| Flujo | Superficie del producto y comprobación |
| --- | --- |
| Mesa | Mesas usa `/api/admin/[tenant]/mesas` para abrir y mandar la ronda. La API de la cuenta cobra en Caja. En local, el mollete costó 7,00 €, se encoló la comanda y la venta cobrada apareció en el historial. |
| Recogida y domicilio | Checkout usa `/api/menu/[tenant]` y `/api/orders/[tenant]`. En local se comprobó el precio web de recogida y la lista asignada a domicilio. Los dos pedidos llegaron a la cola de cocina, se cobraron desde Pedidos y se conciliaron con las sugerencias. Se corrigió el precio de respaldo en el servidor para domicilio. Con una lista asignada y sin precio explícito para un producto, ahora se usa el precio base, como en la carta. |
| Cocina e impresión | La cola usa `/api/print/jobs`. Se simuló la confirmación de una impresora y el fallo de la otra. Dos reintentos conservaron los mismos trabajos y reactivaron solo el fallido. Un acuse de fallo posterior a la confirmación no devolvió el trabajo a la cola. El agente serializa los ciclos y reintenta confirmar el envío antes de volver a pedir trabajos. |
| Segunda unidad al 50 % | `promotionDiscount` ordena las unidades elegibles de mayor a menor, forma parejas y descuenta la más barata de cada pareja. Con molletes de 8 € y 10 €, las pruebas de 2, 3 y 4 unidades dieron descuentos de 4 €, 5 € y 9 €. Quitar una volvió a 5 €. Una regla limitada a recogida dio 0 € en domicilio. El límite de una pareja por pedido no está disponible en la configuración actual. |
| Sellos | `/api/perks/[tenant]` calcula el progreso de pedidos válidos por teléfono y exige la prueba del cliente para consultar o canjear. En el programa aislado de prueba se verificó un sello, el canje en el segundo pedido, el reintento de cobro sin sello extra y la recuperación del premio tras anular el pedido premiado. La regla existente cuenta pedidos válidos al registrarse y excluye anulados y pagos online pendientes. |
| Campañas y otras funciones | Clientes y sus rutas de retención ya tienen campañas por WhatsApp, cupones, promociones, sellos y reseñas. También existen Tarjetas regalo y Colaboradores. Se revisó su encaje en el flujo y se conservaron. Los envíos reales y la emisión de premios en producción quedaron fuera de las pruebas. |

## Probar en staging

1. Usa una base de staging aislada y aplica la migración `20261204100000_store_drink_suggestions`. Usa un restaurante de prueba y desactiva pasarelas, correo y fiscalidad real. La migración deja la regla sin activar.
2. En **Promoción web → Sugerir una bebida**, elige el local, una categoría de molletes, la categoría de bebidas y una bebida que pueda venderse en un toque. Selecciona **Recogida**, **Domicilio** o ambos, activa la regla y guarda. Para domicilio, asigna la carta de **Web propia · A domicilio**.
3. Entra por la carta pública y añade un mollete. Abre el resumen y prueba añadir y quitar la bebida, recargar y cambiar de canal. Prueba también con otra bebida en el carrito y marca la recomendada como agotada. El servidor comprueba precio, canal y disponibilidad antes de añadir. Si hay un cambio externo de stock mientras el resumen sigue abierto, la sugerencia se refresca al volver a la pestaña o en el siguiente sondeo, con un máximo habitual de 30 segundos.
4. Cobra un pedido ficticio desde el panel y abre **Informes → Sugerencias de bebida**. Comprueba los contadores de mostradas, añadidas y pagadas, con el total atribuido por local y canal. Anula el pedido y revisa que sale del recuento de pagadas.
5. Con un agente de impresión de staging actualizado, prueba el fallo de una impresora, el reintento desde el modal y un corte de red al confirmar la impresión. El comportamiento de la impresora física y la recuperación tras reiniciar el agente requieren prueba en el local.

Se cuenta un carrito una vez por local y canal. Quitar el producto antes de pedir conserva la aceptación y evita la atribución al pedido. Un producto añadido en un canal solo se atribuye si se compra en ese canal. La cifra de ventas atribuidas usa una unidad del producto, con IVA y su parte proporcional del descuento del pedido, y excluye pedidos anulados o completamente devueltos. No resta devoluciones parciales por producto. Para medir ventas incrementales hace falta un grupo sin sugerencia.

La prueba reproducible usa `DATABASE_URL` y `NORA_TEST_ORIGIN` de loopback y ejecuta `node scripts/test-web-cross-sell-integration.mjs` contra la aplicación local. Crea un restaurante por ejecución y deja sus datos ficticios disponibles para revisar el panel.
