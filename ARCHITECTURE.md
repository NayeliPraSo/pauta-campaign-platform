# Arquitectura propuesta — MVP

## Visión

`Astro (sitio + /admin)` → `API Express/TypeScript` → `PostgreSQL`; la API se integra con `Veryfi` para OCR. En una etapa posterior, un adaptador WhatsApp consumirá la misma lógica de negocio.

## Estructura inicial orientativa

```text
campaign-platform/
├── frontend/
│   ├── src/
│   │   ├── pages/
│   │   ├── components/
│   │   ├── layouts/
│   │   ├── styles/
│   │   └── lib/
│   └── public/
├── backend/
│   └── src/
│       ├── modules/
│       │   ├── auth/
│       │   ├── participants/
│       │   ├── tickets/
│       │   ├── trivia/
│       │   ├── scores/
│       │   ├── periods/
│       │   └── admin/
│       ├── integrations/veryfi/
│       ├── config/
│       └── database/
├── PROJECT_CONTEXT.md
├── DEVELOPMENT_RULES.md
├── ARCHITECTURE.md
├── IMPLEMENTATION_PLAN.md
├── DECISIONS.md
├── CLAUDE.md
└── AGENTS.md
```

## Límites de responsabilidad

- `auth`: registro, acceso, sesiones y recuperación de contraseña.
- `participants`: perfil y consentimientos versionados.
- `tickets`: carga, validaciones, duplicados, estados y revisiones; adaptador Veryfi encapsulado.
- `trivia`: banco de preguntas, selección aleatoria, partidas, respuestas y temporizador validado por servidor.
- `scores`: movimientos de puntos y cálculos oficiales/provisionales.
- `periods`: ventanas de participación y cierre de resultados.
- `admin`: consultas, revisión y exportaciones; **no** duplicar reglas de tickets/puntos.
- `config`: definición tipada de la configuración de campaña, validación de parámetros y transformación de reglas al formato de persistencia.
- `database`: conexión a PostgreSQL, migraciones e inicialización explícita de las reglas de campaña.

## Modelo relacional conceptual (sujeto a diseño final)

- `participants`: perfil, correo y credenciales web; campos extra configurables.
- `participant_consents`: participante, versión, tipo de consentimiento y fecha.
- `tickets`: participante, periodo de participación, ruta protegida del archivo, OCR original, datos normalizados, estado y marcas de tiempo.
- `ticket_reviews`: historial de decisiones/correcciones y administrador responsable.
- `validation_rules`: reglas de validación de tickets, configuración JSONB, acción ante incumplimiento, estado de habilitación y marcas de tiempo.
- `questions`: enunciado, opciones JSONB, identificador de respuesta correcta, activo.
- `periods`: nombre, inicio, cierre y estado.
- `game_sessions`: participante, ticket único, periodo, inicio, fin, estado y puntos de trivia.
- `game_answers`: partida, pregunta, respuesta, corrección y tiempos.
- `score_events`: movimientos de puntuación ligados a ticket/partida, con fecha de obtención y estado derivable o controlado.
- `admins`: acceso al panel.

**Nota:** Es un modelo conceptual, no un esquema SQL aprobado. Ajustar claves, índices, restricciones y relaciones antes de migrar. El puntaje confirmado se determina a partir de reglas y estado del ticket; evitar doble contabilización.

## Configuración

### Configuración de negocio

La configuración de negocio se define en el backend mediante archivos TypeScript. Se mantiene separada de la identidad visual, los contenidos del frontend y las credenciales.

Componentes actualmente implementados:

```text
backend/src/
├── config/
│   ├── campaign.config.ts
│   ├── campaign.types.ts
│   ├── validateCampaignConfig.ts
│   └── validateCampaignConfig.test.ts
└── database/
    ├── initializeCampaign.ts
    └── initializeCampaign.test.ts
```

Responsabilidades:

- `campaign.config.ts`: definición de los parámetros y reglas de negocio de la campaña.
- `campaign.types.ts`: interfaces y contratos TypeScript de la configuración.
- `validateCampaignConfig.ts`: validación de parámetros y transformación de reglas al formato requerido por PostgreSQL.
- `validateCampaignConfig.test.ts`: pruebas unitarias de validación, transformación y compatibilidad con el motor de reglas.
- `initializeCampaign.ts`: inicialización explícita, transaccional e idempotente de las reglas.
- `initializeCampaign.test.ts`: pruebas unitarias del proceso de inicialización, detección de conflictos y manejo de errores.

### Alcance actual de la configuración

- Identificador y nombre de campaña.
- Zona horaria.
- Habilitación del módulo de tickets.
- Reglas de validación de comprobantes.

La zona horaria y la habilitación general del módulo de tickets están definidas y validadas, pero todavía no controlan las ventanas de participación ni el acceso al módulo.

La configuración de registro, canales, trivia, puntos, periodos y rankings se incorporará conforme avance la implementación de los módulos correspondientes.

### Configuración del frontend y otros recursos

- `campaign.theme.ts` o equivalente: marca, colores, imágenes y textos en frontend.
- La configuración de módulos del frontend se mantiene separada de la configuración de negocio del backend; todavía no existe sincronización automática entre ambas.
- `questions`: PostgreSQL con importador CSV/JSON, pendiente de implementación.
- `.env`: credenciales y secretos, fuera del control de versiones.

## Persistencia e inicialización de reglas de validación

### Modelo de persistencia implementado

Las reglas de validación se almacenan en la tabla `validation_rules` de PostgreSQL.

Campos principales:

| Campo            | Tipo         | Propósito                                    |
| ---------------- | ------------ | -------------------------------------------- |
| `id`             | BIGINT       | Identificador único generado por PostgreSQL. |
| `rule_type`      | VARCHAR(100) | Tipo único de regla de validación.           |
| `configuration`  | JSONB        | Parámetros específicos de la regla.          |
| `failure_action` | VARCHAR(30)  | Acción ante un incumplimiento comprobado.    |
| `is_enabled`     | BOOLEAN      | Indica si la regla está habilitada.          |
| `created_at`     | TIMESTAMPTZ  | Fecha de creación del registro.              |
| `updated_at`     | TIMESTAMPTZ  | Fecha de última actualización del registro.  |

Restricciones:

- Identificador único mediante clave primaria.
- Un único registro por tipo de regla.
- La configuración debe ser un objeto JSON.
- Las acciones de incumplimiento permitidas son `rejected` y `requires_review`.

### Reglas disponibles

| Tipo de regla         | Configuración persistida                                       |
| --------------------- | -------------------------------------------------------------- |
| `purchase_date_range` | `start_date`, `end_date`                                       |
| `minimum_amount`      | `minimum`, `currency`                                          |
| `allowed_merchants`   | `merchants`, `aliases`                                         |
| `required_products`   | `products`, `minimum_quantity`                                 |
| `duplicate_ticket`    | Objeto vacío; utiliza los datos de duplicidad del comprobante. |
| `fraud_detection`     | Objeto vacío; utiliza la clasificación de fraude de Veryfi.    |

Los rangos de fechas de compra son inclusivos y utilizan fechas normalizadas al formato `YYYY-MM-DD`.

Los comercios y productos admiten alias configurables. La cantidad mínima de productos se calcula sumando las cantidades de los productos elegibles.

### Regla de detección de fraude — A5.1

Durante A5.1 se incorporó una sexta regla de validación denominada `fraud_detection`.

La regla utiliza el modelo de persistencia existente de `validation_rules`:

| Campo            | Valor predeterminado |
| ---------------- | -------------------- |
| `rule_type`      | `fraud_detection`    |
| `configuration`  | Objeto JSON vacío.   |
| `failure_action` | `requires_review`    |
| `is_enabled`     | `false`              |

Los valores anteriores corresponden a la configuración predeterminada de la plantilla base y podrán modificarse según los requisitos de cada campaña. En el ambiente actual de pruebas, PostgreSQL conserva la regla habilitada con acción `rejected`, por decisión del usuario. No ejecutar `campaign:init` mientras exista esta diferencia intencional.

La configuración de negocio incorpora la propiedad `fraudDetection` dentro de `tickets.validationRules`, con los parámetros `enabled` y `failureAction`.

La regla no requiere parámetros adicionales para establecer puntuaciones, umbrales de riesgo o acciones individuales por señal de fraude.

Se reutilizó la estructura de persistencia existente sin incorporar nuevas tablas ni columnas. Se verificó la compatibilidad de las restricciones de PostgreSQL.

**Estado:** implementación y pruebas completadas.

### Flujo de inicialización

```text
campaign.config.ts
        │
        ▼
validateCampaignConfig.ts
        │
        ▼
initializeCampaign.ts
        │
        ▼
PostgreSQL: validation_rules
```

La configuración se inicializa explícitamente desde la raíz del proyecto:

```bash
pnpm --filter backend campaign:init
```

El comando realiza las siguientes operaciones:

1. Valida la configuración antes de solicitar una conexión a PostgreSQL.
2. Transforma las reglas al formato de persistencia.
3. Inicia una transacción.
4. Bloquea la tabla `validation_rules` mediante `SHARE ROW EXCLUSIVE MODE` para evitar inicializaciones simultáneas incompatibles.
5. Consulta las reglas existentes.
6. Si la tabla está vacía, registra todas las reglas configuradas, incluidas las deshabilitadas.
7. Si las reglas existentes coinciden con la configuración, finaliza sin modificar los registros.
8. Si existen diferencias, reglas faltantes o adicionales, informa los conflictos y revierte la transacción.
9. Libera la conexión y finaliza con el código de salida correspondiente.

Ante un error durante una transacción iniciada, el inicializador intenta revertir las operaciones realizadas. Si la reversión falla, la conexión se descarta para evitar devolver una conexión potencialmente inconsistente al pool.

El inicializador no ejecuta migraciones ni modifica la estructura de las tablas.

### Actualización de reglas existentes

Modificar `campaign.config.ts` no actualiza automáticamente las reglas persistidas.

El comando `campaign:init` no sobrescribe, elimina ni completa parcialmente configuraciones existentes que presenten diferencias.

Se contempla un comando independiente `campaign:update` para actualizar explícitamente las reglas de campaña. Su implementación, auditoría, versionado y efectos sobre tickets anteriores están pendientes.

La incorporación de `fraud_detection` durante A5.1 contempló tanto la inicialización de nuevas campañas como la incorporación controlada de la regla en campañas previamente inicializadas.

Para las campañas existentes:

- Se conservarán las reglas previamente registradas y sus configuraciones.
- La incorporación de la nueva regla requerirá una operación explícita y autorizada.
- No se modificará el comportamiento de `campaign:init` para completar automáticamente configuraciones parciales.
- No se adelantará la implementación de `campaign:update`.
- No se modificarán retroactivamente los estados ni los registros de auditoría de los comprobantes existentes.

## Evaluación automática de tickets

### Flujo de validación

```text
Comprobante registrado
        │
        ▼
Procesamiento OCR mediante Veryfi
        │
        ▼
Normalización y persistencia de datos OCR
        │
        ▼
Consulta de reglas activas mediante rulesRepository.ts
        │
        ▼
Motor de validación de tickets
        │
        ▼
Decisión automática y registro de auditoría
```

El motor de validación utiliza las reglas activas almacenadas en PostgreSQL, no directamente los valores definidos en `campaign.config.ts`.

### Criterios de decisión

- `approved`: existe al menos una regla activa y todas las reglas activas se cumplen de manera concluyente.
- `rejected`: existe al menos un incumplimiento comprobado cuya acción configurada es `rejected`.
- `requires_review`: existe un resultado no concluyente, un incumplimiento cuya acción es `requires_review` o no existen reglas activas, siempre que no exista otro incumplimiento que determine el rechazo.
- `pending`: el comprobante permanece pendiente cuando no se ha completado correctamente su procesamiento OCR o su validación automática.
- `processing`: estado contemplado en el modelo, todavía no utilizado en el flujo actual.

El rechazo por un incumplimiento comprobado tiene prioridad sobre la revisión manual.

La decisión automática y su registro en `ticket_reviews` se realizan dentro de una misma transacción.

### Protección contra duplicados

La detección de archivos idénticos mediante SHA-256 se realiza antes de registrar un nuevo comprobante y se refuerza mediante una restricción de unicidad en PostgreSQL.

Esta protección opera independientemente de la habilitación de la regla `duplicate_ticket` y del estado del ticket original.

Cuando la regla `duplicate_ticket` está habilitada, las señales de duplicidad proporcionadas por Veryfi se evalúan adicionalmente. Si no existe información suficiente para determinar de manera concluyente la duplicidad, el comprobante requiere revisión manual, salvo que otra regla determine su rechazo.

### Evaluación de sospecha de fraude — A5.1

La detección de fraude se integró como una regla adicional del motor de validación existente, independiente de la protección contra archivos idénticos y de la regla `duplicate_ticket`.

#### Origen de los datos

La clasificación se obtiene del campo `meta.fraud.decision` de la respuesta original de Veryfi.

No se realizan solicitudes adicionales a Veryfi para evaluar esta regla.

La respuesta OCR original continúa almacenándose en `tickets.ocr_data`, incluyendo las señales, puntuaciones, colores, atribuciones, detalles de fraude y advertencias de procesamiento disponibles.

#### Flujo de evaluación

1. Procesar el comprobante mediante Veryfi.
2. Normalizar y persistir los datos OCR junto con la respuesta original.
3. Consultar las reglas activas de la campaña.
4. Obtener la clasificación de fraude cuando `fraud_detection` esté habilitada.
5. Incorporar la clasificación a los datos utilizados por el motor de validación.
6. Evaluar la regla junto con las demás reglas activas.
7. Determinar el estado final del comprobante.
8. Persistir la decisión automática y su registro de auditoría.

#### Resultados de la regla

| Clasificación de Veryfi         | Resultado | Comportamiento                                 |
| ------------------------------- | --------- | ---------------------------------------------- |
| `Not Fraud`                     | `true`    | La regla se cumple.                            |
| `Fraud`                         | `false`   | Se aplica la acción configurada para la regla. |
| `Requires Review`               | `null`    | Requiere revisión manual.                      |
| Ausente, inválida o desconocida | `null`    | Requiere revisión manual.                      |

La clasificación `Fraud` representa un incumplimiento del criterio de riesgo configurado por campaña, no una demostración concluyente de fraude.

La clasificación `Not Fraud` no garantiza la autenticidad del comprobante ni implica su aprobación automática.

Cuando la regla esté deshabilitada, no participará en la evaluación automática del comprobante.

#### Integración con el motor de validación

- Se conservará el contrato de resultados `true`, `false` y `null` del motor existente.
- Se conservarán las acciones de incumplimiento `rejected` y `requires_review`.
- Un incumplimiento cuya acción configurada sea `rejected` tendrá prioridad sobre los resultados que requieran revisión manual.
- La regla de fraude no sustituirá ni invalidará los resultados de las demás reglas activas.
- Las señales individuales, puntuaciones y advertencias de procesamiento OCR no modificarán directamente el resultado de la regla.
- No se incorporarán algoritmos propios de detección de fraude ni umbrales adicionales de riesgo durante A5.1.

#### Persistencia y auditoría

El resultado de `fraud_detection` forma parte de los resultados de validación almacenados en `ticket_reviews.metadata`.

La decisión automática y su registro de auditoría continúan realizándose dentro de una misma transacción.

La incorporación de esta regla no generará reevaluaciones automáticas de comprobantes registrados anteriormente.

#### Integración administrativa en A6

La revisión administrativa podrá consultar la información de fraude conservada en la respuesta OCR original y los resultados de la validación automática.

Un administrador puede revertir un rechazo automático por sospecha de fraude en A6.3 cuando determine que el comprobante es legítimo y cumple las demás reglas aplicables.

La reversión requerirá una justificación obligatoria y un nuevo registro de auditoría, sin sobrescribir ni eliminar la decisión automática original.

La presentación de señales, puntuaciones, detalles y advertencias en la interfaz administrativa queda pendiente dentro de A6; la API de detalle ya proporciona la evidencia OCR.

**Estado:** implementación y pruebas completadas.

### Mensajes públicos de rechazo

El módulo `tickets` utiliza `ticketMessages.ts` para generar mensajes públicos a partir de las reglas que determinaron el rechazo automático.

- El servicio identifica los incumplimientos cuya acción configurada es `rejected`.
- Los tipos de reglas determinantes se almacenan en `ticket_reviews.metadata.rejectionRuleTypes`.
- La respuesta de registro utiliza el campo `message`.
- El historial del participante utiliza el campo `statusMessage`.
- El repositorio consulta la última decisión registrada y recupera los motivos únicamente si corresponde a un rechazo automático.
- Los registros históricos sin motivos explícitos utilizan un mensaje específico únicamente cuando existe un solo incumplimiento concluyente en la evaluación correspondiente.
- Los casos ambiguos o inválidos utilizan un mensaje genérico.
- El frontend conserva los saltos de línea mediante `white-space: pre-line` y utiliza `textContent` para presentar los mensajes.

No se modificaron los contratos públicos de la API ni se incorporaron nuevas tablas o columnas para esta funcionalidad.

## Backend administrativo — A6.1 a A6.3

### Autenticación y autorización

- Módulo `backend/src/modules/admin/auth/`: cuentas independientes de los participantes, sesiones administrativas y cookie de sesión.
- Tablas `admins` y `admin_sessions`, incorporadas mediante las migraciones 008 y 009.
- Los tokens de sesión se almacenan mediante hash; el token original se entrega mediante la cookie.
- `requireAdminAuth` verifica la sesión y expone `res.locals.adminAuth`, que contiene la identidad autenticada (`admin.id`).
- `requireTrustedOrigin` valida el origen de las solicitudes de escritura. En el ambiente local, los orígenes permitidos son `http://localhost:4321` y `http://localhost:3000`. El login también dispone de limitación de intentos administrativa independiente.
- Los endpoints de autenticación evitan caché mediante `Cache-Control: no-store`. Cerrar sesión revoca la sesión; una copia de la cookie antigua no permite volver a utilizarla.

### Rutas de la API administrativa

| Método | Ruta                            | Responsabilidad                                     |
| ------ | ------------------------------- | --------------------------------------------------- |
| POST   | `/api/admin/auth/login`         | Iniciar sesión                                      |
| GET    | `/api/admin/auth/me`            | Consultar la sesión vigente                         |
| POST   | `/api/admin/auth/logout`        | Cerrar sesión                                       |
| GET    | `/api/admin/tickets`            | Consultar comprobantes                              |
| GET    | `/api/admin/tickets/:id`        | Consultar detalle, datos OCR, productos e historial |
| GET    | `/api/admin/tickets/:id/file`   | Acceder al comprobante original autorizado          |
| PATCH  | `/api/admin/tickets/:id`        | Corregir campos permitidos                          |
| POST   | `/api/admin/tickets/:id/review` | Aprobar o rechazar manualmente                      |

Las rutas de comprobantes exigen sesión administrativa. Las dos operaciones de mutación de comprobantes exigen también origen confiable. El revisor no se acepta como parámetro proporcionado por el cliente.

El contrato de corrección contiene `expectedVersion`, `reason` y `changes` (comercio, fecha, importe, moneda, folio y productos mediante sus propiedades autorizadas). El contrato de revisión contiene `expectedVersion`, `reason` y `status` (`approved` o `rejected`). La justificación admite hasta 2000 caracteres y la versión hasta 100. No se aceptan campos adicionales no autorizados.

Las mutaciones exitosas devuelven el identificador, el nuevo estado y la versión actualizada. Las respuestas comprobadas incluyen 400 para entradas inválidas, 401 para ausencia o invalidez de sesión, 403 para origen no permitido, 404 para comprobante inexistente, 409 para versión desactualizada o estado solicitado repetido, y 422 cuando la aprobación no cumple las reglas necesarias. En el último caso se devuelven resultados de validación relevantes al administrador.

### Módulos y responsabilidades

```text
backend/src/modules/admin/tickets/
├── adminTickets.routes.ts
├── adminTickets.controller.ts
├── adminTickets.repository.ts
├── adminTickets.types.ts
├── adminTicketReview.service.ts
├── adminTicketReview.repository.ts
├── adminTickets.test.ts
├── adminTicketReview.test.ts
└── adminTicketReview.integration.test.ts
```

- Las rutas y controladores aplican los controles de acceso, procesan las solicitudes y transforman resultados/errores de dominio en respuestas HTTP.
- El repositorio de consultas obtiene el detalle, los productos vigentes y el historial administrativo, junto con la referencia protegida al original.
- El servicio de revisión valida entradas y transiciones, reevalúa las reglas activas con los datos vigentes y aplica exclusivamente la excepción justificada de fraude cuando corresponde.
- El repositorio de revisión centraliza transacciones, bloqueo de filas, actualizaciones limitadas a campos autorizados y auditoría.
- Se reutilizan el motor de validación de tickets, la extracción de fraude, los mecanismos de duplicidad y la lectura de reglas persistidas. No se duplica la lógica de las reglas en el panel ni se solicita un OCR nuevo para decidir manualmente.

### Persistencia administrativa

La migración `backend/migrations/010_add_ticket_manual_review.sql` fue aplicada en PostgreSQL local:

- `tickets.corrected_products JSONB`: opcional; restricción de arreglo JSON cuando no es nulo. Conserva por separado los productos corregidos.
- `tickets.manually_reviewed BOOLEAN NOT NULL DEFAULT FALSE`: identifica intervención administrativa.
- `ticket_reviews.reviewer_id`: clave foránea a `admins(id)` con `ON DELETE RESTRICT`.
- Restricción que exige `reviewer_id` no nulo para `review_type = 'manual'`.

Se conservan el archivo original, su hash, la respuesta Veryfi original y el participante. El importe sigue sujeto a las restricciones de PostgreSQL. La unicidad de SHA-256 sigue vigente para todos los estados y con independencia de las reglas habilitadas.

### Flujo transaccional de corrección y revisión

1. Validar solicitud y recuperar la identidad administrativa de la sesión.
2. Iniciar transacción y bloquear el comprobante con `SELECT ... FOR UPDATE`.
3. Verificar existencia, versión esperada y transición autorizada. Se utiliza `updated_at::text` como versión opaca, conservando la precisión de PostgreSQL; no debe reconstruirse a partir de la fecha ISO de la interfaz.
4. Aplicar corrección o evaluar aprobación/rechazo con las reglas activas y datos vigentes, según la operación. La reevaluación utiliza el cliente de la transacción.
5. Actualizar únicamente los campos autorizados, el estado cuando corresponda, la marca de intervención manual y la versión. La nueva versión avanza incluso para operaciones muy próximas mediante `clock_timestamp()` y un incremento mínimo de un microsegundo.
6. Insertar una revisión manual con el estado previo/nuevo, revisor, justificación y metadatos de auditoría (acción, datos anteriores y posteriores, evaluación cuando corresponde y referencia a una excepción de fraude conservada, cuando aplica).
7. Confirmar en conjunto; si la actualización o la auditoría fallan, revertir la transacción. Descartar conexiones potencialmente inconsistentes si falla la reversión.

El estado `processing` impide intervenir. Una aprobación exige reglas activas; todas las reglas distintas de fraude deben resultar favorables. La única excepción admisible es la correspondiente al fraude, de manera justificada. No se puede omitir un resultado desfavorable o inconcluso de duplicidad con la regla activa. Las correcciones de tickets aprobados reevalúan la elegibilidad y, cuando corresponde, los devuelven a revisión. La excepción de fraude de una aprobación anterior invalidada no se reutiliza.

Las funciones `saveTicketOcrResult` y `recordAutomaticTicketDecision` del repositorio de tickets protegen las escrituras automáticas frente a comprobantes con intervención manual mediante las condiciones de estado pendiente y `manually_reviewed = FALSE`.

La marca de intervención y el registro de auditoría no dependen de la interfaz visual.

**Estado:** backend de A6.1 a A6.3 implementado, validado, compilado y sincronizado en Git mediante el commit `8da0986`. La presentación administrativa completa continúa en desarrollo. Las pruebas realizadas no certifican seguridad para producción.

## Frontend administrativo — A6.4.1

La interfaz administrativa se implementa dentro del proyecto Astro existente, conservando su modalidad de compilación estática.

### Archivos implementados

- `frontend/src/lib/adminAuth.types.ts`: contratos TypeScript de autenticación administrativa.
- `frontend/src/lib/adminAuth.ts`: servicio de inicio de sesión, consulta de sesión y cierre de sesión administrativa.
- `frontend/src/pages/admin/login.astro`: formulario de acceso administrativo.
- `frontend/src/pages/admin/index.astro`: página inicial de administración.

### Autenticación y seguridad

- Reutilización de `apiFetch`, `ApiError` y `BaseLayout`.
- Consumo de `/api/admin/auth/login`, `/api/admin/auth/me` y `/api/admin/auth/logout`.
- Cookies HttpOnly independientes de las sesiones de participantes.
- Verificación de sesión antes de mostrar información administrativa.
- Redirección al formulario de acceso cuando el backend responde HTTP 401.
- Redirección al panel cuando existe una sesión administrativa vigente.
- Manejo independiente de errores de conexión y ausencia de autenticación.
- Opción de reintentar la verificación ante indisponibilidad del backend.
- Presentación de datos administrativos mediante `textContent`.
- Revalidación de sesión al restaurar páginas desde la caché de navegación.
- Sin almacenamiento de credenciales o tokens en localStorage.

La verificación de sesión desde el navegador controla la presentación de la interfaz. La autenticación y autorización efectivas permanecen exclusivamente en el backend.

El layout administrativo y la navegación se implementaron durante A6.4.2. La bandeja de comprobantes y los formularios de revisión corresponden a las siguientes tareas.

**Estado:** A6.4.1 completada y sincronizada en Git mediante el commit `527dd98`.

## Layout administrativo — A6.4.2

### Archivos y responsabilidades

- `frontend/src/layouts/AdminLayout.astro`: estructura reutilizable, verificación de sesión, presentación de identidad, cierre de sesión y manejo de errores.
- `frontend/src/components/admin/AdminHeader.astro`: encabezado, identidad visual, información administrativa y control de cierre de sesión.
- `frontend/src/components/admin/AdminNavigation.astro`: navegación administrativa y selección de la ruta activa.
- `frontend/src/pages/admin/index.astro`: contenido de la página inicial mediante el layout reutilizable.

### Comportamiento

- Reutilización de `BaseLayout` y los servicios de autenticación existentes.
- Encabezado superior y navegación lateral en escritorio.
- Navegación horizontal en dispositivos móviles.
- Presentación del contenido únicamente después de verificar la sesión administrativa.
- Redirección al inicio de sesión ante HTTP 401.
- Manejo de indisponibilidad del backend y recuperación mediante Reintentar.
- Prevención de verificaciones simultáneas.
- Limpieza de la identidad visual al abandonar la página.
- Revalidación de sesión al restaurar páginas desde la caché de navegación.
- Presentación segura de datos mediante `textContent`.
- Eliminación del contenido duplicado de la página administrativa inicial.
- Enlace de salto al contenido principal para facilitar la navegación mediante teclado.

Los componentes visuales no sustituyen los controles de autorización del backend.

Las nuevas páginas administrativas deberán reutilizar `AdminLayout`. La navegación incorporará únicamente rutas que estén implementadas.

**Estado:** A6.4.2 completada y sincronizada en Git mediante el commit `9d70a09`.

## Bandeja administrativa de comprobantes — A6.4.3

### Archivos implementados

- `frontend/src/lib/adminTickets.types.ts`: contratos de consulta, estados, etiquetas y opciones de paginación.
- `frontend/src/lib/adminTickets.ts`: servicio de consulta administrativa.
- `frontend/src/pages/admin/tickets.astro`: interfaz de consulta, filtros, tabla y paginación.

Se actualizó `AdminNavigation.astro` para incorporar la ruta `/admin/tickets`.

### Consulta de comprobantes

- Reutilización de `AdminLayout` y `apiFetch`.
- Consumo de `GET /api/admin/tickets`.
- Búsqueda por nombre del participante, correo electrónico, comercio o identificador del comprobante.
- Filtro por cualquiera de los cinco estados técnicos existentes.
- Paginación desde PostgreSQL mediante los parámetros `page` y `limit`.
- Cantidades disponibles de 5, 10, 20, 50 y 100 registros por página.
- Cantidad inicial de 20 registros.
- Conservación de filtros al navegar entre páginas.
- Restablecimiento de la primera página al aplicar nuevos filtros.
- Manejo de resultados vacíos y páginas que dejan de existir.

### Presentación y seguridad

- Conservación de identificadores BIGINT como cadenas.
- Formateo de fechas de compra sin desplazamiento de zona horaria.
- Presentación de importes sin asumir una moneda desconocida.
- Indicadores visuales y textuales de estado.
- Desplazamiento horizontal de la tabla en pantallas pequeñas.
- Inicio de la consulta después de verificar la sesión administrativa mediante el estado de visibilidad de `AdminLayout`.
- Cancelación de solicitudes anteriores mediante `AbortController`.
- Limpieza de resultados al abandonar u ocultar la página.
- Presentación segura de datos mediante `textContent`.
- Redirección al login administrativo ante HTTP 401.
- Recuperación de consultas fallidas mediante Reintentar, conservando los filtros aplicados.

No se modificaron el backend, la base de datos ni las reglas de validación.

**Estado:** A6.4.3 completada y sincronizada en Git mediante el commit `3ca27fc`.

## Detalle administrativo del comprobante — A6.4.4

La interfaz administrativa incorpora una página estática de detalle:

- `/admin/tickets/detalle?id=<id>`

### Consulta de información

- Utiliza el endpoint existente `GET /api/admin/tickets/:id`.
- Conserva los identificadores BIGINT como cadenas.
- Valida el identificador antes de consultar el backend.
- Reutiliza la autenticación y el layout administrativo.
- Presenta los datos del participante, compra, archivo y registro.
- Centraliza el formato de fechas e importes mediante `adminTicketPresentation.ts`.

### Recuperación del archivo original

- Utiliza el endpoint administrativo existente de recuperación del archivo.
- Reutiliza el cliente HTTP con credenciales y soporte para respuestas binarias.
- Los archivos se recuperan mediante objetos Blob.
- Las imágenes JPEG y PNG se visualizan directamente.
- Los documentos PDF se ofrecen para descarga sin incrustarse en la interfaz.
- Las referencias temporales de los objetos Blob se liberan cuando dejan de utilizarse.
- No se exponen rutas físicas del almacenamiento.

### Manejo de errores

- La información del comprobante y su archivo original se consultan de manera independiente.
- Un archivo inexistente o un error de conexión no impide consultar los datos ya recuperados.
- Se permite reintentar la consulta del archivo.
- Las respuestas HTTP 401 redirigen al inicio de sesión administrativo.

No se realizaron modificaciones en el backend ni solicitudes adicionales a Veryfi durante esta actividad.

**Estado:** A6.4.4 completada y sincronizada en Git mediante el commit `bcbc905`.

## Presentación administrativa de datos OCR — A6.4.5

### Archivos y responsabilidades

- `frontend/src/lib/adminTicketOcr.ts`: extracción, validación y presentación segura de información OCR.
- `frontend/src/components/admin/AdminTicketOcr.astro`: estructura visual y estilos de la evidencia OCR.
- `frontend/tests/adminTicketOcr.test.mjs`: pruebas automatizadas mediante el ejecutor nativo de Node.js.
- `frontend/src/pages/admin/tickets/detalle.astro`: integración de la presentación OCR en el detalle administrativo.

### Presentación de productos

- La interfaz utiliza los productos vigentes proporcionados por el backend.
- Se identifica si los productos proceden del OCR o de una corrección administrativa.
- Cuando existen productos corregidos, se presentan los campos originales disponibles como evidencia independiente.
- Se respeta un arreglo vacío de productos corregidos, sin recuperar automáticamente los originales.
- Los importes originales se conservan sin recalcularlos.

### Análisis de Veryfi

- Presentación de las tres clasificaciones reconocidas de fraude.
- Manejo de clasificaciones ausentes o desconocidas.
- Conservación de la clasificación original del proveedor.
- Presentación de puntuaciones sin introducir nuevos umbrales ni convertirlas en porcentajes.
- Presentación de atribuciones, señales, detalles descriptivos y campos señalados.
- Presentación de duplicidad y coincidencias sin exponer las URLs del proveedor.
- Separación de las advertencias OCR respecto a las señales de fraude.

### Seguridad y comportamiento

- La información OCR se considera no confiable.
- Se verifica la estructura y el tipo de los datos antes de presentarlos.
- La información dinámica se inserta mediante textContent y nodos del DOM.
- No se utilizan colores proporcionados por Veryfi para determinar clasificaciones.
- La clasificación de fraude no modifica el estado administrativo.
- La evidencia permanece disponible cuando no puede recuperarse el archivo original.
- La información se elimina de la vista cuando se limpia el detalle administrativo.

No se realizaron cambios en el backend, los contratos de la API, la configuración de campaña ni las reglas de validación.

**Estado:** implementación, compilación y pruebas completadas en el ambiente local.

## Invariantes

- Validación de identidad y permisos siempre en backend.
- No repetir preguntas dentro de una partida.
- Una sola partida por ticket; proteger contra solicitudes simultáneas.
- Una aprobación tardía no cambia el instante histórico en que se obtuvo el puntaje.
- Resultados definitivos solo después de revisar pendientes aplicables.
- No borrar evidencia de tickets o partidas invalidadas.

## Decisiones técnicas aún abiertas

- Estrategia definitiva de almacenamiento privado de comprobantes y política de retención.
- Ampliación de las reglas de validación conforme a los requisitos de cada campaña.
- Estrategia definitiva de sesiones para producción y servicio de correo; las sesiones administrativas locales ya están implementadas.
- Límites de carga definitivos por campaña.
- Semántica de ventanas de participación y periodos de puntuación.
- Aplicación efectiva de la zona horaria configurada.
- Control de acceso y disponibilidad de módulos según la configuración de campaña.
- Implementación del comando `campaign:update`.
- Auditoría y versionado de las actualizaciones de reglas.
- Tratamiento de tickets registrados antes de cambios en las reglas de validación.
- Configuración de los módulos de registro, trivia, puntos, periodos y rankings.

Resolver estas decisiones antes de implementar cada área, sin adelantar complejidad.
