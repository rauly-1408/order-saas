# NorApp / order-saas

## Trabajar en un cambio

- Identifica el flujo afectado, el resultado que espera el usuario y el punto de entrada real. Para cambios amplios, resume el plan y los riesgos antes de editar. Para ajustes pequeños, trabaja directamente.
- Sigue los patrones existentes de Next.js App Router, TypeScript, Tailwind y Prisma. Conserva los cambios ajenos y revisa el diff para evitar incluirlos en la entrega.
- Revisa los casos límite relevantes antes de cerrar. Añade pruebas de regresión cuando el comportamiento afectado no quede cubierto por las existentes. Prioriza pedidos, pagos, stock y persistencia de datos.
- En cambios de API o datos, comprueba los permisos, el aislamiento entre restaurantes, la validación del servidor y los efectos de un fallo o reintento. Consulta `docs/SEGURIDAD.md` y `docs/OPERACIONES.md` según corresponda.

## Verificar el resultado

- Usa `npm run typecheck`, ESLint y las pruebas pertinentes de `npm test`. Ejecuta el build cuando sirva para verificar el cambio antes de publicarlo.
- Para UI, comprueba el flujo afectado en móvil (375 px como referencia) y escritorio. Reproduce el estado exacto que motivó el cambio. Por ejemplo, para un editor verifica el campo vacío, enfocado y con contenido. Para un carrusel, verifica el inicio, el final y cómo se reajusta al cambiar el número de tarjetas.
- Distingue entre comprobación de código, prueba funcional y revisión visual. Si falta una sesión, dispositivo o entorno, indica qué quedó sin comprobar.
- Al cambiar el esquema, revisa la migración y el comportamiento con datos existentes. El build local o de preview no acredita que la migración se haya aplicado en producción.

## Publicar y retomar

- Cuando se solicite publicar, verifica que el despliegue de Vercel corresponda al commit esperado y que el dominio sirva ese despliegue. Comprueba el flujo afectado en producción cuando haya acceso y el contexto permita probarlo sin crear pedidos ni cobros reales.
- Al cerrar una tarea que deba retomarse, deja el estado en la respuesta o en el PR. Incluye el enlace, las comprobaciones realizadas y el siguiente paso concreto si queda alguno.
