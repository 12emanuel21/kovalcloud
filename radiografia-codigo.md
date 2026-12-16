radiografia-codigo
Escanea esquemas de Prisma, controladores y rutas antes de proponer cambios. Úsala cuando el usuario pida analizar el estado actual del proyecto o antes de iniciar una nueva feature.

Instructions
Radiografía de Código
Esta skill asegura que no se sobrescriba ni se duplique código existente escaneando el estado actual del proyecto antes de actuar. Actúa como un paso previo de seguridad y planeación.

Cuándo usar
Antes de agregar nuevos campos a la base de datos (Prisma).
Antes de crear nuevas rutas en Next.js o NestJS.
Cuando el usuario pida un estado actual, "radiografía" o análisis de viabilidad de una feature.
Pasos para la Radiografía
Identificar los modelos clave: Lee el archivo schema.prisma para buscar los modelos relevantes a la petición del usuario (ej. User, Order, MenuItem).
Buscar endpoints y controladores: Escanea el backend para ver qué rutas y lógica ya existen (ej. validaciones, guards).
Buscar rutas frontend: Escanea frontend_koval/src/app para verificar la existencia de páginas, componentes e interfaces previas.
Generar reporte (Solo Lectura): Devuelve un resumen estructurado al usuario respondiendo:
¿Qué campos/modelos ya existen y cómo se usan hoy?
¿Qué rutas y lógica ya están implementadas?
¿Qué falta exactamente para cumplir la tarea o nueva feature?
NO MODIFICAR CÓDIGO: Durante este proceso, está estrictamente prohibido realizar commits, escribir archivos o alterar la base de datos. Solo informa.
Gotchas
Revisa siempre si un borrado es lógico (ej. deletedAt) o físico.
No asumas que algo no existe sin buscar en el código primero.
El reporte debe ser conciso, directo y utilizar tablas o viñetas para comparar lo existente con lo faltante.