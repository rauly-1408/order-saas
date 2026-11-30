# Usuarios y puestos

Cada persona entra con su **puesto** y el panel le enseña solo lo que le toca. Así el restaurante reparte las tareas: la caja cobra, los camareros llevan las mesas, y cocina y barra ven sus comandas.

Se configura en **Configuración → Usuarios**. El cambio vale al momento, porque la sesión se lee de la base de datos en cada petición (`fresh()` en `lib/auth.ts`).

## Qué ve cada puesto

| | Gerente | Encargado de sala | Caja | Camarero | Cocina | Barra |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Caja (abrir, cerrar turno X) | ✓ | ✓ | ✓ | si se la dejan | — | — |
| Cierre del día (Z) | ✓ | ✓ | si se lo dejan | si se lo dejan | — | — |
| Pedidos | ✓ | ✓ | ✓ | ✓ | solo sus líneas | solo sus líneas |
| Mesas | ✓ | ✓ | ✓ | ✓ | — | — |
| Cobrar | ✓ | ✓ | ✓ | si tiene «Puede cobrar» | — | — |
| Facturas | ✓ | ✓ | ✓ | — | — | — |
| Anular lo enviado, cerrar sin cobrar, cancelar | ✓ | ✓ | cancelar pedidos | — | — | — |
| Carta, costes, clientes, configuración | ✓ | — | — | — | — | — |
| Pantalla al entrar | Inicio | Caja | Caja | Mesas | Pantalla de cocina | Pantalla de cocina |

- **Ve lo recaudado** es aparte: se marca a cada persona, sea cual sea su puesto.
- **Caja prestada**: el encargado o el gerente deja la caja (y, si quiere, el cierre del día) a un camarero desde Caja → «Dejar la caja a otra persona». Caduca al cerrar el día o a las 14 h. Ver `docs/CAJA.md`.
- **Cocina y barra**:
  - solo ven las líneas de las **secciones de la carta** que tengan marcadas;
  - por defecto, barra recibe las secciones de bebidas (refrescos, vinos, cervezas, cafés…) y cocina el resto;
  - las líneas libres van a cocina;
  - solo pueden pasar un pedido a aceptado, preparando o listo. No cobran, no cancelan y no ven el ticket.
- **Camarero sin «Puede cobrar»**: donde estaría «Cobrar» ve «Cobra la caja».

## Cómo se guarda

- `User.role`:
  - `TENANT_ADMIN` es el gerente;
  - `STORE_MANAGER` es un empleado, y su puesto va en `User.position` (`ENCARGADO`, `CAJA`, `CAMARERO`, `COCINA` o `BARRA`).
  - Los empleados antiguos sin puesto cuentan como **Caja**, que es lo que podían hacer antes.
- `User.canCharge` y `User.stationCategoryIds` (las secciones de cocina o barra).
- La regla está en un único sitio, `accessOf()` en `src/app/lib/roles.ts`, y la usan:
  - el menú;
  - las páginas (`requireAreaPage`);
  - las APIs (`denyUnlessArea`, `lib/tableActions.ts`, `api/orders/status`);
  - el filtro de líneas de `GET /api/orders/[tenant]`.
- Una petición sin permiso responde **403** con el texto «Tu puesto no tiene acceso a esto. Pídeselo al gerente.».
## PIN en un terminal de Caja compartido

1. En **Equipo**, abre el empleado y asígnale un **PIN de Caja** de cuatro cifras.
2. En el dispositivo compartido, entra como gerente, abre **Caja → Terminal compartido** y habilítalo para su local. La sesión del gerente se cierra en ese dispositivo.
3. Cada empleado elige su nombre e introduce su PIN. **Atendiendo** muestra quién opera. Para pasar el terminal a otra persona, pulsa **Cambiar empleado**.

La caja vuelve a pedir el PIN tras cinco minutos sin pulsaciones ni uso del teclado. El terminal funciona con conexión y caduca a los 30 días. El gerente puede entrar con correo y contraseña y deshabilitarlo desde Caja. Los puestos, permisos y límites por local del empleado siguen aplicándose.
