# Equipo y Control horario

La rama reutiliza el acceso PIN y el registro de eventos del equipo. Los cambios del PR #290 son la base de este trabajo.

## Uso

- **Empleados** muestra el puesto, local, estado de la cuenta y estado laboral. El efectivo, las pausas y la hora de entrada salen de los eventos del servidor. El listado conserva su actualización de 15 segundos mientras se editan los permisos.
- **Control horario** permite fichar, consultar el histórico y exportar en CSV o imprimir y guardar como PDF desde el navegador. Los filtros se aplican sobre la fecha de entrada en Madrid. Las jornadas nocturnas se asignan al día de entrada. Los informes agrupan por empleado, local, día, semana y mes, con un máximo de 4000 jornadas por consulta y 20 por página.
- **Permisos** conserva el editor de NORA para cuentas, acceso y permisos de puesto. En los terminales autorizados el empleado se identifica con su PIN y registra su jornada con la sesión vigente. El fichaje mantiene sus permisos de acceso.
- El gerente puede corregir eventos, cerrar jornadas abiertas y registrar una jornada omitida. Cada corrección exige motivo y almacena las versiones anterior y posterior, el responsable y el momento. Los originales de la jornada se conservan. Una corrección válida de la jornada en curso invalida los formularios de fichaje que tengan la versión anterior.
- En hora local, el editor rechaza las horas inexistentes del cambio a horario de verano y pide elegir la ocurrencia cuando una hora se repite en otoño. Los instantes se persisten en UTC.
- El estado **Incidencia** identifica una secuencia inválida o una jornada que lleva abierta más de 16 horas. El informe no calcula horas extraordinarias.

## Datos y comprobaciones

La migración `20261130190000_attendance_corrections` agrega una tabla de correcciones e índice. Mantiene los estados y eventos existentes, y el flujo de fichaje conserva la protección transaccional contra solicitudes simultáneas. En el registro de jornada se conservan eventos y correcciones. El alcance de conservación, copias y acceso durante cuatro años debe validarse en la configuración operativa de cada instalación. Este documento no declara cumplimiento normativo completo.

Para validar, aplica las migraciones y ejecuta NORA con PostgreSQL local. `scripts/test-attendance-integration.mjs` rechaza destinos ajenos a localhost y comprueba fichaje mediante PIN, cambio de estado, peticiones simultáneas, turnos partidos, permisos, aislamiento, correcciones, jornadas omitidas, paginación y exportaciones. Las pruebas unitarias de `attendanceHistory.test.ts` cubren pausas y cambios de hora.

Las correcciones y los informes de equipo requieren rol de gerente. El encargado y el empleado pueden fichar y consultar su historial con su propia sesión. Los reportes históricos usan el puesto actual de la ficha y el local registrado al abrir la jornada.
