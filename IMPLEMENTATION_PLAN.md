# Plan incremental de implementación

**Estado actual:** implementación incremental del MVP en un ambiente de pruebas. Actualmente se trabaja en la Etapa 2 — Tickets y Veryfi. Las actividades A1, A2, A3, A4, A5 y A5.1 se encuentran completadas en implementación y pruebas. A6 — Bandeja administrativa y revisión manual está en progreso. A6.3 se encuentra completada y sincronizada en Git. A6.4.1 se encuentra completada y sincronizada en Git. A6.4.2 se encuentra completada y sincronizada en Git. A6.4.3 se encuentra completada y sincronizada en Git. A6.4.4 se encuentra completada y sincronizada en Git. A6.4.5 cuenta con la presentación de datos OCR y alertas de Veryfi implementada y validada. La siguiente tarea prevista es A6.4.6 — Formularios de corrección, aprobación y rechazo. El cierre en Git de A5.1 no consta en las verificaciones disponibles.

Cada nueva etapa o actividad requiere confirmación del usuario. El avance de la implementación no implica autorización para realizar despliegues, modificar entornos de producción o incorporar funcionalidades fuera del alcance acordado.

## Seguimiento general

| Etapa     | Descripción                        | Estado                 |
| --------- | ---------------------------------- | ---------------------- |
| 0         | Preparación del proyecto y entorno | Completada             |
| 1         | Registro web y autenticación       | Implementación parcial |
| 2         | Tickets y Veryfi                   | En progreso            |
| 3         | Trivia                             | Pendiente              |
| 4         | Puntos y periodos                  | Pendiente              |
| 5         | Administración y exportaciones     | Pendiente              |
| Posterior | Integración WhatsApp               | Fuera del primer MVP   |

Los estados representan el avance técnico actual. Una etapa no se considera completamente terminada hasta satisfacer sus criterios de aceptación y ejecutar las verificaciones correspondientes.

## Etapa 0 — Preparación

- Revisar estos documentos y confirmar pendientes bloqueantes.
- Inicializar repositorio y carpetas solo cuando el usuario lo indique.
- Definir scripts pnpm, TypeScript, variables de entorno de ejemplo y conexión local a PostgreSQL.
  **Listo cuando:** el entorno arranque, el proyecto compile y haya instrucciones reproducibles.

## Etapa 1 — Registro web

- Esquema inicial de participantes, consentimientos y administradores.
- Registro configurable, login, sesión y recuperación de contraseña.
- Rutas privadas de participante y panel.
  **Listo cuando:** flujos válidos e inválidos estén probados y las contraseñas no se guarden en claro.

## Etapa 2 — Tickets y Veryfi

- Subida segura, OCR, normalización y reglas configurables.
- Detección de duplicados; aprobación automática segura; revisión por excepción.
- Bandeja admin y auditoría de correcciones/decisiones.
  **Listo cuando:** un ticket aprobado, pendiente, rechazado y duplicado tenga comportamiento correcto y verificable.

### Seguimiento de actividades

| Actividad | Descripción                                         | Estado      |
| --------- | --------------------------------------------------- | ----------- |
| A1        | Integración de validación automática de tickets     | Completada  |
| A2        | Resultados de validación en la API                  | Completada  |
| A3        | Historial y presentación de tickets                 | Completada  |
| A4        | Configuración e inicialización de reglas de campaña | Completada  |
| A5        | Pruebas integrales del flujo de tickets             | Completada  |
| A5.1      | Validación por sospecha de fraude                   | Completada  |
| A6        | Bandeja administrativa y revisión manual            | En progreso |

### A1 — Integración de validación automática de tickets

- Integración del motor de validación con el registro de comprobantes.
- Recuperación de reglas activas desde PostgreSQL.
- Evaluación de duplicados mediante SHA-256 y señales de Veryfi.
- Exclusión del ticket actual durante la búsqueda de duplicados.
- Decisiones automáticas de aprobación, rechazo o revisión manual.
- Persistencia transaccional de decisiones y registros de auditoría.
- Conservación del estado pendiente cuando no se completa correctamente el procesamiento OCR o la validación.

**Estado:** completada. Implementación, pruebas unitarias y comprobación integral del flujo real de participación realizadas satisfactoriamente durante A5.

### A2 — Resultados de validación en la API

- Mensajes de registro según el estado del comprobante.
- Incorporación de comercio, fecha de compra, importe, moneda y mensaje de estado al historial del participante.
- Conservación de los controles de autenticación y propiedad de los comprobantes.
- Exclusión de información interna o sensible en las respuestas públicas.
- Pruebas unitarias del repositorio y del registro de comprobantes mediante la API.

**Estado:** completada. Las pruebas HTTP del historial autenticado y los controles de acceso fueron verificadas satisfactoriamente durante A5.

### A3 — Historial y presentación de tickets

- Presentación diferenciada de los cinco estados técnicos de tickets.
- Mensajes de resultado según el estado devuelto por la API.
- Visualización de comercio, fecha de compra, importe y moneda.
- Manejo de datos no disponibles.
- Presentación adaptable a dispositivos móviles y escritorio.
- Conservación de los controles existentes de carga de comprobantes.

**Estado:** completada. Implementación, comprobaciones estáticas, revisión visual y verificación integral de carga y actualización del historial realizadas satisfactoriamente.

### A4 — Configuración e inicialización de reglas de campaña

- Configuración tipada de campaña mediante TypeScript.
- Validación de parámetros y transformación al formato de persistencia.
- Configuración individual de las cinco reglas de validación disponibles.
- Alias configurables para comercios y productos.
- Inicialización explícita de reglas mediante:

```bash
pnpm --filter backend campaign:init
```

- Inicialización transaccional e idempotente.
- Detección de diferencias sin sobrescribir configuraciones existentes.
- Manejo de errores, reversión de transacciones y descarte de conexiones cuando corresponde.
- Documentación de código en español.

#### Verificaciones realizadas

- 27 pruebas automatizadas de configuración, validación y transformación de reglas.
- 18 pruebas unitarias del inicializador de campaña.
- Total: 45 pruebas automatizadas exitosas.
- Comprobaciones estáticas mediante `pnpm check`.
- Sincronización autorizada de las reglas existentes del ambiente de pruebas.
- Inicialización desde una tabla vacía en un esquema aislado de PostgreSQL.
- Verificación de idempotencia, incluyendo la conservación de identificadores y marcas de tiempo.
- Detección de conflictos mediante una diferencia intencional en el importe mínimo.
- Verificación del código de salida ante conflictos.
- Comprobación de que las reglas existentes no fueron sobrescritas.
- Verificación de integridad de las reglas del esquema original.
- Eliminación autorizada del esquema aislado utilizado para las pruebas.
- Revisión final del código fuente y de las pruebas automatizadas.
- Revisión de consistencia de los documentos del proyecto.
- Ejecución final de las 45 pruebas automatizadas, sin fallos, cancelaciones ni omisiones.
- Comprobación estática final del backend y frontend mediante `pnpm check`, sin errores, advertencias ni sugerencias de Astro.
- Compilación exitosa del backend y frontend mediante `pnpm build`.
- Generación correcta de las cinco páginas estáticas del frontend.
- Verificación de espacios en blanco y saltos de línea finales de los archivos nuevos.
- Verificación del inventario de archivos modificados y nuevos, sin incorporar archivos generados durante la compilación.
- Registro de los cambios en Git mediante el commit `021294a` — Implementar configuración e inicialización de reglas de campaña.
- Verificación de sincronización de la rama `main` con `origin/main`.

Los escenarios de errores de inserción, fallos de reversión y descarte de conexiones defectuosas fueron comprobados mediante pruebas unitarias. No se provocaron estos fallos en PostgreSQL real.

#### Limitaciones y pendientes

- `campaign:update` todavía no está implementado.
- La auditoría y el versionado de cambios de configuración están pendientes.
- El tratamiento de tickets registrados antes de una actualización de reglas está pendiente.
- La zona horaria y la habilitación general del módulo de tickets todavía no controlan las ventanas de participación ni el acceso al módulo.
- La configuración actual contiene valores de prueba, no condiciones comerciales definitivas.
- La regla de rango de fechas de compra permanece deshabilitada y utiliza fechas provisionales.

**Estado:** completada. Implementación, pruebas automatizadas, pruebas de integración, documentación, compilación y registro en Git concluidos satisfactoriamente.

### A5 — Pruebas integrales del flujo de tickets

#### Verificaciones realizadas

- Verificación del registro y acceso de participantes de pruebas.
- Confirmación de las pruebas previas de inicio de sesión, cierre de sesión y protección de rutas privadas.
- Verificación de la persistencia de la sesión después del reinicio del backend.
- Carga de comprobantes desde la interfaz web.
- Procesamiento OCR mediante la integración real con Veryfi.
- Normalización y persistencia de los datos extraídos.
- Evaluación automática de las reglas activas almacenadas en PostgreSQL.
- Verificación de los estados resultantes de la validación.
- Protección contra el registro de archivos duplicados mediante SHA-256.
- Persistencia de decisiones automáticas y registros de auditoría.
- Presentación de mensajes de resultado al participante.
- Actualización de contadores e historial de comprobantes.
- Verificación de la presentación del módulo de tickets en escritorio y dispositivos móviles.
- Verificación del dashboard del participante y de los módulos habilitados.
- Comprobación HTTP del historial sin autenticación.
- Comprobación HTTP del historial con una sesión válida.
- Verificación del aislamiento de comprobantes entre participantes.

#### Escenarios de validación

| Prueba | Escenario                                           | Resultado esperado                 | Resultado |
| ------ | --------------------------------------------------- | ---------------------------------- | --------- |
| 01     | Comprobante que cumple las reglas activas           | `approved`                         | Superada  |
| 02     | Comercio no permitido                               | `rejected`                         | Superada  |
| 03     | Importe inferior al mínimo requerido                | `rejected`                         | Superada  |
| 04     | Ausencia de productos participantes                 | `requires_review`                  | Superada  |
| 05     | Registro de un archivo previamente registrado       | HTTP 409, sin nuevo registro       | Superada  |
| 06     | Fallo de autenticación durante el procesamiento OCR | `pending`, sin decisión automática | Superada  |

Total: 6 de 6 escenarios funcionales superados.

El estado `processing` está contemplado en el modelo, pero todavía no se utiliza en el flujo actual. No se provocó una transición a este estado.

#### Persistencia y auditoría

- Ticket 12: aprobación automática.
- Ticket 13: rechazo por comercio no permitido.
- Ticket 14: rechazo por importe inferior al mínimo.
- Ticket 15: revisión manual por ausencia de productos participantes.
- El intento de registro duplicado no generó un nuevo comprobante ni un registro adicional de auditoría.
- Ticket 16: procesamiento pendiente debido a un fallo controlado de autenticación de Veryfi.
- El ticket pendiente por fallo del OCR no generó una decisión automática ni un registro de auditoría.
- Se comprobó la existencia de ocho comprobantes y cuatro registros de auditoría al finalizar los escenarios.

#### Autenticación y aislamiento

- La solicitud `GET /api/tickets` sin una sesión válida devolvió HTTP `401 Unauthorized`, sin información de comprobantes ni participantes.
- Se registró un participante adicional para verificar el aislamiento de información.
- El participante con comprobantes registrados visualizó sus ocho tickets.
- El nuevo participante visualizó sus contadores en cero y un historial vacío.
- La solicitud autenticada del nuevo participante devolvió HTTP `200 OK` con la respuesta `{"success":true,"data":[]}`.
- Se confirmó el aislamiento del historial entre las cuentas utilizadas durante la prueba.

#### Observaciones y limitaciones

- Veryfi interpretó incorrectamente la fecha de compra de uno de los comprobantes. Esta diferencia no afectó la decisión automática porque la regla de rango de fechas permanece deshabilitada.
- El comprobante pendiente por fallo del OCR conserva `MXN` como moneda, aunque no dispone de datos OCR.
- El código HTTP `201` del escenario de procesamiento pendiente no se comprobó directamente; el registro exitoso, su estado y persistencia fueron confirmados mediante el frontend y PostgreSQL.
- El fallo de autenticación de Veryfi se simuló mediante una variable de entorno temporal, sin modificar el código fuente ni el archivo `.env`.
- Se restauró el arranque habitual del backend después de la simulación, sin ejecutar una nueva solicitud OCR para verificar las credenciales restauradas.
- Veryfi identificó alertas de posible fraude en varios comprobantes utilizados durante las pruebas.
- Un comprobante sintético fue identificado por Veryfi mediante la alerta `generated document`, aunque fue aprobado automáticamente por cumplir las reglas de participación vigentes.
- Como resultado de las pruebas integrales de A5, se propuso incorporar una regla configurable de validación por sospecha de fraude. La propuesta fue confirmada posteriormente durante A5.1, donde se documentan sus decisiones y actividades de implementación.
- Las alertas de fraude no constituyen por sí solas evidencia concluyente de fraude.
- Las pruebas se realizaron en un ambiente de pruebas y no constituyen una certificación de seguridad ni de preparación para producción.

**Estado:** completada. Pruebas funcionales de extremo a extremo, persistencia, auditoría, autenticación HTTP y aislamiento entre participantes verificadas satisfactoriamente dentro del alcance actual.

### A5.1 — Validación por sospecha de fraude

#### Implementación realizada

- Incorporación de `fraud_detection` como sexta regla configurable de validación.
- Evaluación basada exclusivamente en `meta.fraud.decision` de Veryfi.
- Integración con el motor de validación, configuración de campaña, inicializador y auditoría.
- Conservación de la precedencia de rechazo sobre revisión manual.
- Conservación de la respuesta OCR original y de la evidencia de fraude.
- Generación de mensajes públicos con los motivos determinantes del rechazo.
- Compatibilidad con registros históricos y mensajes genéricos ante motivos ambiguos.
- Presentación de mensajes con múltiples motivos en el registro y el historial del participante.

#### Verificaciones realizadas

- Ejecución exitosa de 172 pruebas automatizadas de detección de fraude, validación, configuración e inicialización.
- Ejecución posterior de 79 pruebas automatizadas del generador de mensajes, servicio, repositorio y rutas de tickets. Ambas ejecuciones contienen pruebas en común.
- Incorporación autorizada de la sexta regla en PostgreSQL sin cambios en la estructura de las tablas.
- Verificación de conflictos e idempotencia del inicializador.
- Ticket 18: aprobación automática con la regla de fraude deshabilitada, aunque Veryfi clasificó el comprobante como `Fraud`.
- Ticket 19: rechazo automático con la regla habilitada y acción `rejected`.
- Verificación de la persistencia de decisiones y registros de auditoría.
- Verificación funcional del historial con mensajes específicos y genéricos de rechazo.
- Conservación de los estados de los comprobantes existentes.
- Comprobaciones estáticas del backend y frontend sin errores.

#### Configuración actual

La plantilla base conserva `fraud_detection` deshabilitada y la acción `requires_review`.

Por decisión del usuario, el ambiente actual de pruebas mantiene la regla habilitada y la acción `rejected`.

Esta diferencia es intencional. No ejecutar `campaign:init` mientras las configuraciones sean diferentes.

#### Alcance y limitaciones

- Los escenarios de clasificación de fraude no reproducidos mediante solicitudes reales a Veryfi fueron comprobados mediante pruebas automatizadas.
- Los mensajes con múltiples motivos fueron comprobados mediante pruebas automatizadas, sin validación visual específica.
- No se incorporaron algoritmos propios de fraude, umbrales adicionales ni Veryfi Lens.
- No se implementó `campaign:update`.
- No se realizaron reevaluaciones automáticas de comprobantes existentes.
- La revisión administrativa y la reversión justificada de rechazos automáticos corresponden a A6.
- No se modificaron entornos de producción.

**Estado:** completada en implementación, pruebas automatizadas y validación funcional dentro del alcance acordado. Pendientes de cierre: comprobación general, compilación y registro en Git.

### A6 — Bandeja administrativa y revisión manual

**Estado general:** en progreso. Backend administrativo completado y sincronizado en Git. Interfaz administrativa en implementación incremental.

| Subactividad    | Descripción                                                                              | Estado                                                     |
| --------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| A6.1            | Autenticación administrativa                                                             | Backend implementado; sesión y cierre verificados por HTTP |
| A6.2            | Consulta administrativa de comprobantes                                                  | Backend implementado; detalle verificado por HTTP          |
| A6.3            | Corrección de datos y revisión manual                                                    | Completada                         |
| A6.4.1 | Autenticación administrativa en Astro | Completada |
| A6.4.2 | Layout administrativo y navegación | Completada |
| A6.4.3 | Bandeja de comprobantes, filtros y paginación | Completada |
| A6.4.4 | Detalle y visualización del comprobante original | Completada |
| A6.4.5 | Presentación de datos OCR y alertas de Veryfi | Implementación y pruebas completadas |
| A6.4.6 | Formularios de corrección, aprobación y rechazo | Pendiente |
| A6.4.7 | Historial de auditoría | Pendiente |
| A6.4.8 | Pruebas integrales del panel | Pendiente |

#### A6.1 — Autenticación administrativa

- Cuentas y sesiones administrativas separadas de participantes, con migraciones 008 y 009.
- Rutas de login, consulta de sesión y logout.
- Validación de sesión, autorización, origen confiable y limitación de intentos de login.
- Verificación HTTP de inicio de sesión, sesión vigente, ausencia de sesión y revocación después del logout.

#### A6.2 — Consulta administrativa de comprobantes

- Rutas de consulta de lista, detalle y acceso autorizado al archivo original.
- Detalle con información del participante, datos vigentes, evidencia OCR original, productos e historial de revisiones.
- Separación entre el repositorio de consultas y el repositorio de escritura administrativa.
- Pruebas automatizadas del módulo de consulta incluidas en la regresión de A6.3. La prueba HTTP documentada en esta actividad confirmó el detalle autenticado; no constituye por sí sola una prueba funcional completa de la lista o descarga de archivos.

#### A6.3 — Corrección de datos y revisión manual

##### Implementación realizada

- Migración `010_add_ticket_manual_review.sql`: productos corregidos, marca de intervención manual, relación del revisor con administradores y restricciones de auditoría.
- Servicio y repositorio de revisión administrativa, contratos, controladores y rutas para corregir (PATCH) y decidir (POST review).
- Validación estricta de cambios, decisión, justificación y versión; protección de evidencia y campos no autorizados.
- Transacciones PostgreSQL con bloqueo de fila, control de versión, actualización y auditoría atómicas.
- Aprobación manual condicionada a reglas activas: ninguna excepción para duplicidad u otras reglas de campaña; únicamente excepción justificada de fraude.
- Reevaluación de comprobantes aprobados al corregir; conservación controlada de excepciones de fraude vigentes.
- Protección frente a sobrescritura automática de campos o estado después de intervención manual.

##### Verificaciones automatizadas

| Verificación                                          | Resultado                                                    |
| ----------------------------------------------------- | ------------------------------------------------------------ |
| TypeScript backend (`pnpm --dir backend check`)       | Sin errores                                                  |
| Regresión: validación y módulos administrativos       | 209 pruebas exitosas, incluidas las 35 unitarias de revisión |
| Integración de revisión administrativa con PostgreSQL | 71 pruebas exitosas, sin fallos ni omisiones                 |
| Autenticación administrativa | 15 pruebas exitosas |
| Repositorio de comprobantes | 22 pruebas exitosas |
| Total de pruebas automatizadas | 317 pruebas exitosas |

La ejecución de integración sin las variables de activación omite la suite; esa ejecución no se contabiliza como una prueba exitosa. La ejecución habilitada confirmó las 71 pruebas.

Desde la raíz del proyecto, ejecutar las pruebas de regresión entrando primero a `backend`, para que fish expanda correctamente el comodín:

```fish
cd backend
pnpm exec tsx --test src/modules/admin/tickets/adminTicketReview.test.ts src/modules/admin/tickets/adminTickets.test.ts src/modules/tickets/validation/*.test.ts
cd ..
```

La integración utiliza la única base local de pruebas, no producción. Detener el backend durante la suite y confirmar que el nombre de base corresponde al entorno local. Desde la raíz:

```fish
env RUN_ADMIN_TICKET_INTEGRATION_TESTS=true ADMIN_TICKET_TEST_DB_NAME=pauta_campaign_platform pnpm --dir backend exec tsx --test src/modules/admin/tickets/adminTicketReview.integration.test.ts
```

Escenarios cubiertos: correcciones totales y parciales, valores nulos y productos vacíos; transiciones válidas e inválidas; aprobación condicionada al importe, moneda y reglas activas; duplicidad SHA-256 y Veryfi, exclusión del propio ticket, fraude y excepciones vigentes; versiones obsoletas, operaciones concurrentes, reversión si falla la auditoría, tickets inexistentes y protección de escrituras automáticas.

##### Pruebas funcionales HTTP

Se verificaron 24 solicitudes con curl en la API local, utilizando un comprobante sintético de prueba y sin solicitar procesamiento nuevo a Veryfi.

| Escenario                                                                | Resultado comprobado |
| ------------------------------------------------------------------------ | -------------------- |
| Consulta de sesión sin autenticación                                     | 401                  |
| Login, sesión autenticada y detalle                                      | 200                  |
| Mutaciones sin sesión (corrección y revisión)                            | 401                  |
| Origen externo o ausente en mutaciones autenticadas                      | 403                  |
| Campos protegidos o justificación ausente                                | 400                  |
| Comprobante inexistente (consulta, corrección y revisión)                | 404                  |
| Aprobación con importe inferior al mínimo                                | 422                  |
| Corrección de importe de 100 a 200 MXN y consulta posterior              | 200                  |
| Aprobación con versión obsoleta                                          | 409                  |
| Aprobación con la versión vigente y consulta posterior                   | 200                  |
| Repetición de aprobación                                                 | 409                  |
| Rechazo de comprobante aprobado y consulta posterior                     | 200                  |
| Logout                                                                   | 200                  |
| Consulta de sesión tras logout, con cookie eliminada y con copia antigua | 401                  |

##### Verificación de persistencia y limpieza — 22 de diciembre de 2026

- La migración 010 se aplicó correctamente; las migraciones 001 a 009 ya estaban registradas.
- La prueba HTTP utilizó el comprobante temporal 97; terminó rechazado con importe de 200 MXN y `manually_reviewed = TRUE`.
- Tres revisiones manuales (63, 64 y 65) registraron respectivamente corrección, aprobación y rechazo, con el administrador autenticado, motivos y estados correspondientes.
- Se cerró la sesión y se eliminaron los archivos temporales de cookies.
- Se eliminaron exclusivamente el comprobante temporal y sus tres revisiones dentro de una transacción. Las consultas de verificación devolvieron cero registros temporales para ese comprobante y su historial.
- Se preservaron los 11 comprobantes existentes y se verificó que la configuración de reglas del ambiente de prueba permaneciera disponible.
- Las comprobaciones de limpieza de las pruebas de integración devolvieron cero participantes, administradores y comprobantes temporales.
- No se solicitó un respaldo adicional de la única base de datos local de pruebas, conforme a la indicación del usuario.

##### Cierre de A6.3 — 28 de diciembre de 2026

- Comprobación estática exitosa del backend.
- Comprobación estática exitosa de 20 archivos del frontend, sin errores, advertencias ni sugerencias.
- Compilación exitosa del backend y frontend.
- Generación correcta de las cinco páginas existentes del frontend.
- Ejecución adicional de 37 pruebas automatizadas de autenticación administrativa y repositorio de comprobantes.
- Total de 317 pruebas automatizadas exitosas.
- 24 comprobaciones funcionales HTTP exitosas.
- Verificación de `git diff --check` y revisión de archivos registrados.
- Commit `8da0986`: implementar autenticación, consulta y revisión manual de comprobantes.
- Push exitoso y sincronización comprobada entre `main` y `origin/main`.
- Directorio de trabajo limpio al finalizar el cierre.

**Estado de A6.3:** completada en implementación, validación, compilación y registro en Git. Las pruebas locales no constituyen una certificación de producción.

### A6.4 — Interfaz del panel administrativo

La interfaz administrativa se desarrollará incrementalmente sobre Astro y TypeScript, utilizando los servicios existentes del backend.

#### A6.4.1 — Autenticación administrativa

##### Implementación realizada

- Creación de contratos TypeScript para autenticación administrativa.
- Servicio de autenticación administrativa reutilizando el cliente HTTP existente.
- Página de inicio de sesión en `/admin/login`.
- Página administrativa inicial en `/admin`.
- Verificación de sesión y protección visual del contenido.
- Inicio y cierre de sesión.
- Redirecciones según el estado de autenticación.
- Manejo de errores de conexión y opción de reintentar.
- Aislamiento entre sesiones administrativas y de participantes.
- Revalidación de sesión ante restauraciones desde la caché de navegación.

##### Archivos incorporados

- `frontend/src/lib/adminAuth.types.ts`
- `frontend/src/lib/adminAuth.ts`
- `frontend/src/pages/admin/login.astro`
- `frontend/src/pages/admin/index.astro`

##### Verificaciones estáticas

- `pnpm --dir frontend check`: 24 archivos analizados, cero errores, advertencias y sugerencias.
- `pnpm --dir frontend build`: compilación exitosa de siete páginas estáticas.

##### Pruebas funcionales

| Prueba | Resultado |
| --- | --- |
| Acceso administrativo sin sesión | Superada |
| Credenciales incorrectas | Superada |
| Inicio de sesión con credenciales correctas | Superada |
| Conservación de sesión al recargar | Superada |
| Redirección desde el login con sesión vigente | Superada |
| Acceso al dashboard sin sesión de participante | Superada |
| Sesiones administrativa y de participante simultáneas | Superada |
| Cierre de sesión administrativa | Superada |
| Conservación de sesión del participante | Superada |
| Acceso administrativo después del logout | Superada |
| Manejo de indisponibilidad del backend | Superada |
| Recuperación mediante el botón Reintentar | Superada |

Las comprobaciones funcionales se realizaron en el navegador y en el ambiente local de pruebas.

##### Alcance y limitaciones

- La página `/admin` constituye una interfaz inicial de autenticación y no el panel administrativo definitivo.
- La compilación del frontend continúa siendo estática.
- La verificación visual de sesión no sustituye la autorización del backend.
- La bandeja de comprobantes, navegación, presentación de fraude y revisión manual desde la interfaz permanecen pendientes.

**Estado:** A6.4.1 completada, compilada y sincronizada en Git mediante el commit `527dd98`.

#### A6.4.2 — Layout administrativo y navegación

##### Implementación realizada

- Creación del layout administrativo reutilizable.
- Creación de los componentes de encabezado y navegación.
- Centralización de la verificación y cierre de sesión.
- Presentación de la identidad del administrador autenticado.
- Navegación lateral adaptable a dispositivos móviles.
- Identificación de la ruta activa.
- Manejo de errores de conexión y recuperación.
- Eliminación del contenido duplicado de la página inicial.
- Conservación del funcionamiento del panel de participantes.

##### Archivos incorporados

- `frontend/src/layouts/AdminLayout.astro`
- `frontend/src/components/admin/AdminHeader.astro`
- `frontend/src/components/admin/AdminNavigation.astro`

##### Archivo modificado

- `frontend/src/pages/admin/index.astro`

##### Verificaciones estáticas

- `pnpm --dir frontend check`: 27 archivos analizados, cero errores, advertencias y sugerencias.
- `pnpm --dir frontend build`: siete páginas estáticas generadas correctamente.
- `git diff --check`: sin errores.

##### Pruebas funcionales

| Prueba | Resultado |
| --- | --- |
| Visualización del encabezado, navegación y contenido | Superada |
| Identificación del administrador | Superada |
| Selección de la opción Inicio | Superada |
| Conservación de sesión al recargar | Superada |
| Adaptación a dispositivos móviles | Superada |
| Cierre de sesión administrativa | Superada |
| Protección visual del panel sin sesión | Superada |
| Manejo de indisponibilidad del backend | Superada |
| Recuperación de la conexión mediante Reintentar | Superada |
| Conservación del funcionamiento del panel de participantes | Superada |

Total de comprobaciones funcionales: 10 de 10 superadas.

##### Alcance

- No se modificó el backend.
- No se incorporaron dependencias adicionales.
- No se crearon nuevas rutas.
- La bandeja de comprobantes se implementará durante A6.4.3.

**Estado:** A6.4.2 completada, compilada y sincronizada en Git mediante el commit `9d70a09`.

#### A6.4.3 — Bandeja de comprobantes, filtros y paginación

##### Implementación realizada

- Contratos TypeScript de consulta administrativa.
- Servicio de comunicación con la API.
- Nueva ruta `/admin/tickets`.
- Incorporación de Comprobantes al menú administrativo.
- Tabla con identificador, participante, comercio, folio, fecha de compra, importe, estado y fecha de registro.
- Búsqueda y filtros desde el backend.
- Paginación y selección de cantidad por página.
- Indicadores visuales de los cinco estados.
- Manejo de carga, errores y resultados vacíos.
- Cancelación de solicitudes anteriores.
- Protección de consultas mediante sesión administrativa.
- Adaptación de la tabla a dispositivos móviles.

##### Archivos incorporados

- `frontend/src/lib/adminTickets.types.ts`
- `frontend/src/lib/adminTickets.ts`
- `frontend/src/pages/admin/tickets.astro`

##### Archivo modificado

- `frontend/src/components/admin/AdminNavigation.astro`

##### Verificaciones estáticas

- Se corrigieron los errores iniciales de nulabilidad de TypeScript mediante referencias del DOM previamente validadas.
- `pnpm --dir frontend check`: 30 archivos analizados, cero errores, advertencias y sugerencias.
- `pnpm --dir frontend build`: ocho páginas estáticas generadas correctamente.
- `git diff --check`: sin errores.

##### Pruebas funcionales

| Prueba | Resultado |
| --- | --- |
| Consulta del listado de comprobantes | Superada |
| Selección de Comprobantes en el menú | Superada |
| Presentación de datos e indicadores de estado | Superada |
| Búsqueda por comercio | Superada |
| Búsqueda por identificador | Superada |
| Filtro por estado | Superada |
| Combinación de búsqueda y estado | Superada |
| Paginación con cinco registros por página | Superada |
| Cambio de cantidad y regreso a primera página | Superada |
| Restablecimiento de filtros | Superada |
| Manejo de resultados vacíos | Superada |
| Adaptación a pantallas móviles | Superada |
| Acceso sin sesión administrativa | Superada |
| Indisponibilidad y recuperación del backend | Superada |
| Revocación de sesión durante una consulta | Superada |

Total de comprobaciones funcionales: 15 de 15 superadas.

##### Alcance y limitaciones

- No se realizaron modificaciones en el backend.
- No se incorporaron dependencias adicionales.
- No se insertaron registros adicionales para probar la paginación.
- No se incorporaron operaciones de escritura ni revisión manual.
- La búsqueda por nombre y correo está contemplada en el contrato existente; las pruebas de búsqueda documentadas del frontend verificaron comercio e identificador.
- La visualización del detalle y del archivo original corresponde a A6.4.4.

**Estado:** A6.4.3 completada y sincronizada en Git mediante el commit `3ca27fc`.

#### A6.4.4 — Detalle y visualización del comprobante original

##### Objetivo

Permitir que un administrador consulte la información de un comprobante y recupere su archivo original antes de realizar una revisión manual.

##### Implementación

- Incorporación de la acción Ver detalle en la bandeja administrativa.
- Creación de la página `/admin/tickets/detalle`.
- Validación de identificadores BIGINT sin pérdida de precisión.
- Ampliación de los contratos TypeScript administrativos.
- Incorporación de respuestas binarias al cliente HTTP.
- Centralización de la presentación de fechas e importes.
- Presentación de los datos del participante, compra y registro.
- Visualización de imágenes JPEG y PNG.
- Descarga del archivo original.
- Descarga de documentos PDF sin visualización incrustada.
- Manejo independiente de errores de consulta y recuperación del archivo.

##### Archivos involucrados

- `frontend/src/lib/api.ts`
- `frontend/src/lib/adminTickets.ts`
- `frontend/src/lib/adminTickets.types.ts`
- `frontend/src/lib/adminTicketPresentation.ts`
- `frontend/src/pages/admin/tickets.astro`
- `frontend/src/pages/admin/tickets/detalle.astro`

##### Comprobaciones técnicas

| Comprobación | Resultado |
|---|---|
| `pnpm --dir frontend check` | 32 archivos; 0 errores, 0 advertencias y 0 sugerencias |
| `pnpm --dir frontend build` | 9 páginas generadas correctamente |
| `git diff --check` | Sin problemas detectados |

##### Pruebas funcionales

- [x] Apertura del detalle desde la bandeja.
- [x] Presentación correcta de los datos del participante.
- [x] Presentación correcta de los datos del comprobante.
- [x] Visualización de una imagen JPEG.
- [x] Descarga de la imagen original.
- [x] Conservación de la sesión al recargar.
- [x] Regreso a la bandeja administrativa.
- [x] Manejo de identificadores inválidos.
- [x] Manejo de comprobantes inexistentes.
- [x] Adaptación a dispositivos móviles.
- [x] Redirección al login cuando no existe sesión administrativa.
- [x] Conservación del funcionamiento del portal de participantes.
- [x] Visualización y descarga de imágenes PNG.
- [x] Manejo de archivos originales inexistentes.
- [x] Recuperación del archivo mediante Reintentar.
- [x] Descarga y apertura correcta de documentos PDF.

**Resultado:** 16 de 16 escenarios funcionales satisfactorios.

##### Limpieza de pruebas

Se utilizó un registro temporal con identificador 98 y un documento PDF sintético para verificar la descarga y recuperación de archivos.

La eliminación del registro y del archivo temporal fue confirmada en el ambiente local.

No se realizaron solicitudes adicionales a Veryfi ni se modificaron los comprobantes preexistentes.

##### Cierre

- Implementación completada.
- Compilación completada.
- Pruebas funcionales completadas.
- Documentación actualizada.
- Cierre mediante commit y push.

Las validaciones se realizaron en el ambiente local y no constituyen una certificación de seguridad para producción.

**Estado:** A6.4.4 completada y sincronizada en Git mediante el commit `bcbc905`.

#### A6.4.5 — Presentación de datos OCR y alertas de Veryfi

##### Objetivo

Presentar la evidencia obtenida mediante OCR y Veryfi para facilitar la revisión administrativa de comprobantes, sin modificar las reglas de validación ni realizar operaciones de escritura.

##### Implementación realizada

- Extracción segura de información OCR.
- Presentación de productos vigentes y productos corregidos.
- Consulta de productos originales como evidencia independiente.
- Presentación de clasificaciones, señales, puntuaciones y atribuciones de fraude.
- Presentación de coincidencias de duplicidad.
- Presentación independiente de advertencias OCR.
- Manejo de información ausente, incompleta o inválida.
- Adaptación a dispositivos móviles.
- Conservación de los controles de autenticación administrativa.

##### Archivos involucrados

- `frontend/src/lib/adminTicketOcr.ts`
- `frontend/src/components/admin/AdminTicketOcr.astro`
- `frontend/tests/adminTicketOcr.test.mjs`
- `frontend/src/pages/admin/tickets/detalle.astro`

##### Verificaciones técnicas

| Comprobación | Resultado |
| --- | --- |
| `node --test frontend/tests/adminTicketOcr.test.mjs` | 12 de 12 pruebas satisfactorias |
| `pnpm --dir frontend check` | 35 archivos; 0 errores, advertencias o sugerencias |
| `pnpm --dir frontend build` | 9 páginas generadas correctamente |
| `git diff --check` | Sin errores |

##### Pruebas funcionales

- Presentación de productos extraídos mediante OCR.
- Presentación de las clasificaciones de fraude.
- Conservación independiente del estado administrativo.
- Presentación de señales, detalles y advertencias OCR.
- Presentación de información de duplicidad.
- Manejo de comprobantes sin información OCR.
- Presentación de productos corregidos administrativamente.
- Conservación de productos OCR originales como evidencia.
- Respeto de un arreglo vacío de productos corregidos.
- Consulta de información OCR sin archivo original disponible.
- Adaptación a dispositivos móviles.
- Protección visual de la interfaz sin sesión administrativa.

Las pruebas funcionales fueron confirmadas por la desarrolladora en el ambiente local.

##### Limpieza de pruebas

Se utilizaron los comprobantes temporales 99 y 100 para verificar la presentación de productos corregidos y arreglos vacíos de productos.

Se confirmó la limpieza de los registros temporales. No se crearon archivos físicos ni se realizaron solicitudes adicionales a Veryfi.

##### Alcance y limitaciones

- No se modificó el backend.
- No se incorporaron dependencias adicionales.
- No se modificaron las reglas de validación.
- Los registros sintéticos verificaron la presentación visual, no las operaciones auditadas de corrección.
- La corrección, aprobación y rechazo desde la interfaz corresponden a A6.4.6.
- El historial de auditoría corresponde a A6.4.7.
- Las pruebas locales no constituyen una certificación de seguridad para producción.

**Estado:** implementación, compilación y pruebas completadas. Cierre de entrega mediante commit y push.

## Etapa 3 — Trivia

- Importador de preguntas CSV/JSON a PostgreSQL.
- Selección aleatoria sin repetir, partida por ticket y tiempo validado en servidor.
- Fin por error, timeout o agotamiento de preguntas.
- Permitir partida provisional si ticket pendiente.
  **Listo cuando:** respuestas, límites, duplicados y reintentos indebidos estén probados.

## Etapa 4 — Puntos y periodos

- Puntos por trivia o compra según configuración.
- Confirmación/invalidez asociada a estado del ticket.
- Periodos, acumulación independiente/global, rankings y desempate.
- Separar cierre de participación de cierre de resultados.
  **Listo cuando:** ranking y desempate sean correctos con tickets aprobados tardíamente y rechazados.

## Etapa 5 — Administración y exportaciones

- Búsquedas, filtros y paginación simples.
- Consulta de participantes, tickets, partidas y clasificaciones.
- Exportaciones CSV/Excel y lista de posibles ganadores.
  **Listo cuando:** operación básica se haga sin consultar manualmente la base de datos.

## Etapa posterior — WhatsApp

- Elegir/verificar proveedor, webhooks y requisitos vigentes.
- Identificación y vinculación segura con cuentas web.
- Adaptar interacción de tickets/trivia al canal sin duplicar reglas de negocio.
  **No forma parte del primer MVP web.**

## Protocolo por tarea para un asistente

1. Leer contexto, reglas, decisiones y plan.
2. Identificar etapa y objetivo exactos.
3. Explicar cambio mínimo y archivos afectados.
4. Esperar aprobación si implica nuevas decisiones, dependencias o cambios arquitectónicos.
5. Implementar solo lo solicitado.
6. Ejecutar verificaciones disponibles y reportar resultados reales.
7. Actualizar documentación de decisiones y seguimiento cuando corresponda.
8. Al terminar y verificar una modificación de varios archivos, revisar los cambios, ejecutar commit y push y comprobar la sincronización remota. No declarar estos pasos realizados sin verificar su salida.
