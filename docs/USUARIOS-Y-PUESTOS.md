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
## Acceso por PIN y permisos individuales

Desde **Equipo**, añade a la persona con su nombre y puesto. El correo es opcional para empleados y obligatorio para gerentes. Abre **Editar** para asignar un PIN de cuatro cifras y ajustar los permisos individuales. Los puestos existentes conservan sus permisos predeterminados hasta que el gerente los personaliza. Los gerentes y administradores siguen entrando con correo y contraseña.

En un dispositivo del restaurante, el gerente habilita **Terminal compartido** desde Caja y selecciona un local. El empleado selecciona su nombre e introduce su PIN. El terminal y las operaciones quedan vinculados al local. **Cambiar empleado** está disponible en el panel y el terminal se bloquea tras cinco minutos de inactividad. El registro del dispositivo caduca a los 30 días y el gerente puede deshabilitarlo desde Caja. Los PIN anteriores de seis cifras siguen funcionando hasta que el gerente los cambia. El PIN usa scrypt con sal y un secreto del servidor. Cinco fallos bloquean temporalmente el terminal o la identidad durante 15 minutos. Restablecer el PIN invalida la sesión anterior del empleado y borra el bloqueo de su identidad.

Los permisos se comprueban al ejecutar la operación. Los informes de ventas requieren acceso a informes y recaudación. La anulación de un pedido cobrado requiere también permiso de devoluciones y utiliza la pasarela o el flujo presencial existente. El botón del cajón envía una orden a la impresora configurada para el local. **Reabrir último cierre** abre una nueva sesión vinculada al cierre anterior mediante `reopenedFromId`.

En **Equipo → Actividad del equipo**, el gerente puede consultar las últimas 50 operaciones. El registro `EmployeeOperation` guarda quién actuó, cuándo, en qué restaurante y local, y qué operación realizó. Cuando existe un registro asociado, guarda también su identificador. Las operaciones de ámbito general, como editar a un empleado de todos los locales, pueden tener el local vacío. No se guardan PIN, contraseñas ni datos de facturación en este registro.

La migración `20261130110000_employee_access` añade campos y el registro de operaciones. Conserva cuentas, pedidos, cierres y documentos fiscales existentes.
