# Registro de decisiones del proyecto

## Confirmadas

- Campañas aisladas por despliegue/base de datos; no multi-tenant.
- Astro + TypeScript (sitio y panel), Express + TypeScript (API), PostgreSQL, pnpm, Veryfi.
- Desarrollo web primero; WhatsApp posterior, con backend independiente del canal.
- Configuración de campaña en TypeScript; identidad visual separada.
- Preguntas en PostgreSQL; importación CSV/JSON; sin editor visual inicial.
- Registro web con correo y contraseña; campos configurables; consentimientos versionados.
- OCR y reglas con aprobación automática para casos claros y revisión humana por excepción.
- Cinco estados técnicos de ticket: `pending`, `processing`, `requires_review`, `approved` y `rejected`; preservar OCR original y auditoría.
- El estado `processing` está contemplado en el modelo, pero todavía no se utiliza en el flujo actual.
- Diferenciar los tickets pendientes de procesamiento o validación (`pending`) de aquellos que requieren intervención humana (`requires_review`).
- Jugar provisionalmente con ticket pendiente; puntos no oficiales hasta aprobación; rechazo invalida puntos.
- Una partida por ticket admitido.
- Trivia hasta fallar o timeout; preguntas aleatorias sin repetir; tiempo/puntos configurables.
- Mecánica alternativa de puntos por compra.
- Periodos configurables; acumulación independiente o total por campaña.
- Ranking visible en vivo, al cierre o solo ganadores, configurable.
- Desempate: primero en alcanzar puntuación, con hora del servidor.
- Un rol de administrador; panel dentro de Astro; exportaciones CSV/Excel.
- Premios entregados fuera de plataforma; sin constructor visual ni permisos complejos.

### Configuración e inicialización de campañas

- La configuración de negocio de la campaña se define en `backend/src/config/campaign.config.ts`.
- La configuración utiliza interfaces TypeScript y validaciones explícitas antes de su inicialización.
- Cada campaña dispone de identificador, nombre, zona horaria y configuración de módulos.
- Las reglas de validación de tickets se almacenan en PostgreSQL, en la tabla `validation_rules`.
- El motor de validación consulta las reglas activas almacenadas en PostgreSQL.
- Las reglas de validación disponibles son `purchase_date_range`, `minimum_amount`, `allowed_merchants`, `required_products`, `duplicate_ticket` y `fraud_detection`.
- Cada regla puede habilitarse o deshabilitarse individualmente.
- Cada regla permite configurar la acción ante un incumplimiento comprobado: `rejected` o `requires_review`.
- Los resultados no concluyentes requieren revisión manual; un incumplimiento comprobado cuya acción sea `rejected` tiene prioridad sobre la revisión manual.
- Si no existen reglas activas, el ticket requiere revisión manual.
- Los comercios y productos admiten alias configurables para reconocer variaciones en los datos extraídos mediante OCR.
- La cantidad mínima de productos requeridos corresponde a la suma de las cantidades de los productos elegibles, no a una cantidad mínima individual por producto.
- La fecha de compra se normaliza al formato `YYYY-MM-DD`, conservando la información original en la respuesta OCR.
- Los rangos de fechas de compra son inclusivos e independientes de las ventanas de participación y los periodos de puntuación.
- La detección de archivos idénticos mediante SHA-256 impide registrar nuevamente un mismo archivo, independientemente del estado del ticket original y de la habilitación de la regla `duplicate_ticket`.
- La inicialización de reglas se realiza explícitamente mediante `pnpm --filter backend campaign:init`.
- La inicialización es transaccional y utiliza un bloqueo de tabla para evitar inicializaciones simultáneas incompatibles.
- Si no existen reglas persistidas, se registra el conjunto completo de reglas configuradas, incluidas las deshabilitadas.
- Si las reglas persistidas coinciden con la configuración, la inicialización finaliza sin modificar los registros existentes.
- Si existen diferencias, reglas faltantes o reglas adicionales, la inicialización informa los conflictos y finaliza con un código de salida distinto de cero, sin sobrescribir las reglas existentes.
- Los cambios en `campaign.config.ts` no se aplican automáticamente a PostgreSQL.
- Se contempla un mecanismo explícito de actualización mediante `campaign:update`, separado de la inicialización y pendiente de implementación.
- La configuración actual corresponde a un ambiente de pruebas y sus valores no constituyen condiciones comerciales definitivas.

### Validación por sospecha de fraude — A5.1

- Se incorporó una sexta regla de validación de comprobantes denominada `fraud_detection`, independiente de la regla `duplicate_ticket`.
- La regla podrá habilitarse o deshabilitarse individualmente por campaña.
- La plantilla base mantendrá la regla deshabilitada (`enabled: false`) y utilizará `requires_review` como acción predeterminada ante incumplimientos.
- La evaluación automática se basará exclusivamente en el campo `meta.fraud.decision` de la respuesta de Veryfi.
- Los resultados de la regla serán:
  - `Not Fraud`: resultado favorable (`true`).
  - `Fraud`: incumplimiento de la regla (`false`).
  - `Requires Review`: resultado no concluyente (`null`).
  - Clasificación ausente, inválida o desconocida: resultado no concluyente (`null`).
- Ante la clasificación `Fraud`, la acción será `rejected` o `requires_review`, según la configuración de la campaña.
- Los resultados no concluyentes requerirán revisión manual independientemente de la acción configurada, salvo que exista otra regla cuyo incumplimiento determine el rechazo.
- Se conservará la precedencia de rechazo del motor de validación existente.
- La clasificación `Not Fraud` no garantiza la autenticidad del comprobante ni implica su aprobación automática.
- La clasificación `Fraud` representa un incumplimiento del criterio de riesgo configurado por campaña, no una demostración concluyente de fraude.
- Las señales, puntuaciones, colores, atribuciones y detalles proporcionados por Veryfi se conservarán como evidencia de apoyo en la respuesta OCR original.
- Las señales individuales de fraude y las advertencias de `meta.warnings` no determinarán directamente el resultado de la nueva regla.
- No se implementarán umbrales propios de riesgo, algoritmos adicionales ni acciones independientes por tipo de fraude durante A5.1.
- El resultado de la regla se incorporará al registro de auditoría de la validación automática.
- La incorporación de la regla tendrá efectos prospectivos sobre los nuevos comprobantes. No se ejecutarán reevaluaciones automáticas ni modificaciones retroactivas de estados o registros de auditoría existentes.
- Durante A6.3 se implementó la reversión justificada de un rechazo automático por sospecha de fraude cuando un administrador determine que el comprobante es legítimo y cumple las demás reglas aplicables.
- La reversión administrativa requerirá una justificación obligatoria y conservará la decisión automática original junto con la nueva decisión manual en el historial de auditoría.
- La integración de Veryfi Lens y los mecanismos adicionales de identificación de dispositivos y seguimiento de frecuencia de envíos quedan fuera del alcance de A5.1.

- En el ambiente actual de pruebas se mantiene habilitada la regla `fraud_detection`, con `rejected` como acción ante incumplimientos, por decisión del usuario.
- La plantilla base conserva la regla deshabilitada y la acción `requires_review`.
- La diferencia entre la configuración base y PostgreSQL es intencional. No ejecutar `campaign:init` mientras exista esta diferencia.

**Estado:** implementación y pruebas completadas.

### Mensajes públicos de rechazo

- Mostrar todos los motivos determinantes del rechazo automático.
- Excluir los incumplimientos cuya acción configurada sea revisión manual y los resultados no concluyentes.
- Utilizar un generador compartido de mensajes públicos para el registro y el historial de comprobantes.
- Conservar los motivos determinantes en `ticket_reviews.metadata.rejectionRuleTypes`.
- Para registros históricos sin motivos explícitos, recuperar el motivo únicamente cuando la última decisión sea un rechazo automático y su evaluación contenga un solo incumplimiento concluyente.
- Utilizar un mensaje genérico cuando no sea posible identificar los motivos de manera confiable.
- No exponer información técnica interna, identificadores de otros comprobantes, puntuaciones ni señales específicas de fraude.
- Conservar los estados y registros de auditoría históricos sin modificaciones retroactivas.

**Estado:** implementación y pruebas completadas.

### Revisión administrativa de comprobantes — A6.1 a A6.3

- Las cuentas y sesiones administrativas son independientes de las cuentas de participantes. No existe registro público de administradores en el alcance actual.
- La autorización administrativa se verifica en la API; las operaciones de escritura requieren además un origen de solicitud permitido. La identidad del revisor se obtiene de la sesión, nunca del cuerpo de la solicitud.
- Se permite consultar la lista de comprobantes, el detalle con evidencia OCR e historial, y el archivo original mediante rutas administrativas protegidas.
- Los únicos campos editables durante una corrección son comercio, fecha de compra, importe total, moneda, folio y productos. No se permite modificar directamente el estado, el archivo original, el hash, el OCR ni el participante mediante el endpoint de corrección.
- Los campos escalares opcionales admiten `null`; un arreglo vacío de productos expresa ausencia de productos corregidos. `corrected_products = NULL` representa la ausencia de una corrección de productos y permite utilizar el OCR original.
- Toda corrección y decisión manual exige una justificación no vacía y la versión vigente del comprobante (`expectedVersion`). Las intervenciones concurrentes con la misma versión no pueden sobrescribirse entre sí.
- Transiciones permitidas:

| Estado actual     | Corregir | Aprobar       | Rechazar |
| ----------------- | -------- | ------------- | -------- |
| `pending`         | Sí       | Sí, si cumple | Sí       |
| `processing`      | No       | No            | No       |
| `requires_review` | Sí       | Sí, si cumple | Sí       |
| `approved`        | Sí       | No            | Sí       |
| `rejected`        | Sí       | Sí, si cumple | No       |

- Corregir un comprobante no lo aprueba automáticamente. Si ya estaba aprobado, se evalúan nuevamente las reglas activas; cuando deja de cumplir las condiciones de aprobación, pasa a `requires_review`.
- La aprobación manual exige al menos una regla activa y el cumplimiento concluyente de todas las reglas activas distintas de `fraud_detection`, independientemente de su acción configurada ante incumplimiento.
- **Opción A confirmada:** no se permite aprobar manualmente un duplicado confirmado ni un resultado de duplicidad no concluyente cuando está activa la regla correspondiente. Un duplicado de Veryfi confirmado contra un comprobante de la campaña bloquea la aprobación sin importar el estado del comprobante original.
- La regla de fraude es la única excepción permitida para la aprobación manual justificada; una alerta o clasificación inconclusa nunca permite ignorar otras reglas. Una alerta no constituye una demostración concluyente de fraude.
- Una corrección posterior de un comprobante aprobado puede conservar una excepción de fraude previamente autorizada solo cuando resulta aplicable a la aprobación vigente y el resultado de fraude sigue coincidiendo; no se reutilizan excepciones de aprobaciones anteriores invalidadas. Se registra la referencia de la revisión que autorizó la excepción.
- El registro de la intervención y la actualización del comprobante son atómicos. El historial conserva administrador, motivo, estados, datos anteriores/posteriores y resultados de validación cuando corresponde.
- La migración `010_add_ticket_manual_review.sql` incorpora productos corregidos, marca `manually_reviewed`, relación del revisor con `admins` y obligatoriedad del revisor en revisiones manuales.
- La marca de intervención manual protege los datos y el estado frente a posteriores escrituras del procesamiento automático; la evidencia existente se conserva.
- Los escenarios funcionales de A6.3 se verificaron en el ambiente local de pruebas, con datos sintéticos, sin solicitudes adicionales a Veryfi. No se efectuaron cambios en producción.

**Estado:** A6.3 completada, validada, compilada y sincronizada en Git mediante el commit `8da0986`.

### Interfaz del panel administrativo — A6.4.1

- El acceso administrativo se implementa dentro del proyecto Astro existente.
- Se mantienen las rutas y sesiones administrativas independientes de las sesiones de participantes.
- La ruta `/admin/login` corresponde al acceso administrativo.
- La ruta `/admin` corresponde a la página inicial de administración.
- No se incorpora un mecanismo público de registro de administradores.
- Se reutiliza el cliente HTTP existente sin duplicar la lógica de comunicación con el backend.
- Debido a la compilación estática actual, la interfaz verifica la sesión administrativa desde el navegador antes de mostrar contenido protegido.
- La autorización real de los datos y operaciones continúa siendo responsabilidad del backend.
- Un fallo de conexión no se interpreta como ausencia de sesión.
- El cierre de sesión administrativa no modifica la sesión del participante.
- Se conserva la identidad visual existente de la plataforma.
- La página administrativa inicial utiliza el layout y la navegación reutilizables implementados durante A6.4.2.

**Estado:** A6.4.1 completada y sincronizada en Git mediante el commit `527dd98`.

### Layout administrativo — A6.4.2

- Utilizar un layout administrativo independiente del layout de participantes.
- Reutilizar `BaseLayout`, los estilos globales y los servicios de autenticación existentes.
- Centralizar la verificación de sesión y el cierre de sesión en `AdminLayout`.
- Separar el encabezado y la navegación en componentes reutilizables.
- Utilizar navegación lateral en escritorio y horizontal en dispositivos móviles.
- Mantener oculto el contenido administrativo hasta verificar la sesión.
- Incorporar únicamente enlaces a rutas administrativas implementadas.
- Mantener la identidad visual actual de Pauta Campaign Platform.
- Conservar la autorización efectiva de las operaciones en el backend.
- No modificar el funcionamiento del panel de participantes.

**Estado:** A6.4.2 completada y sincronizada en Git mediante el commit `9d70a09`.

### Bandeja administrativa — A6.4.3

- Reutilizar las consultas administrativas existentes sin modificar el backend.
- Ejecutar la búsqueda, los filtros y la paginación en el servidor.
- Mantener 20 comprobantes por página como cantidad predeterminada.
- Permitir seleccionar 5, 10, 20, 50 o 100 registros por página.
- Regresar a la primera página al aplicar nuevos filtros.
- Representar los estados mediante colores y etiquetas textuales, sin modificar las decisiones de validación.
- Conservar los identificadores BIGINT como cadenas.
- No asumir una moneda cuando los datos del comprobante son incompletos.
- Esperar la confirmación de sesión administrativa antes de consultar los comprobantes.
- Cancelar solicitudes obsoletas y evitar conservar resultados administrativos al abandonar la página.
- Redirigir al login cuando una consulta devuelve HTTP 401.
- Incorporar la visualización del detalle y del archivo original en A6.4.4.

**Estado:** A6.4.3 completada y sincronizada en Git mediante el commit `3ca27fc`.

### Detalle administrativo y archivo original — A6.4.4

- Mantener la generación estática de Astro utilizando un parámetro de consulta para identificar el comprobante.
- Reutilizar los endpoints administrativos existentes sin modificar el backend.
- Centralizar la presentación de fechas e importes para la bandeja y el detalle.
- Recuperar los archivos mediante solicitudes HTTP autenticadas.
- Visualizar directamente las imágenes JPEG y PNG.
- Permitir la descarga de documentos PDF sin incrustarlos en el panel.
- Conservar la información del comprobante cuando falle la recuperación del archivo.
- Permitir reintentar la consulta del archivo de manera independiente.
- No exponer referencias físicas del almacenamiento.
- Mantener la edición de datos, presentación de alertas y decisiones administrativas fuera del alcance de esta actividad.

**Estado:** A6.4.4 completada y sincronizada en Git mediante el commit `bcbc905`.

### Presentación de evidencia OCR y alertas — A6.4.5

- Reutilizar la información OCR suministrada por el endpoint administrativo de detalle.
- Diferenciar los productos vigentes de la evidencia OCR original.
- Respetar las correcciones administrativas, incluyendo los arreglos vacíos de productos.
- Mantener la clasificación de Veryfi independiente del estado del comprobante.
- Conservar las clasificaciones originales y traducir únicamente los nombres conocidos de señales.
- Mantener los mensajes descriptivos originales proporcionados por Veryfi.
- Mostrar las puntuaciones sin establecer nuevos criterios de fraude.
- Diferenciar las advertencias de procesamiento OCR de las señales de fraude.
- No exponer URLs proporcionadas por Veryfi ni incorporar un visor de la respuesta JSON completa.
- Utilizar el ejecutor nativo de pruebas de Node.js sin incorporar dependencias adicionales.
- Mantener las operaciones de corrección, aprobación y rechazo fuera del alcance de esta actividad.

**Estado:** implementación y pruebas completadas.

## Propuestas, no cerradas

- Nombre definitivo del repositorio y paquetes.
- Ampliación de `campaign.config.ts` para incorporar la configuración de registro, trivia, puntos, periodos, rankings y otros módulos conforme avance su implementación.
- Aplicación efectiva de la zona horaria configurada a las ventanas de participación y periodos.
- Aplicación efectiva de la habilitación de módulos al control de acceso y disponibilidad de funcionalidades.
- Diseño e implementación del comando `campaign:update`.
- Estrategia de auditoría, versionado y trazabilidad de cambios en las reglas de validación.
- Tratamiento de los tickets registrados antes de una actualización de las reglas de campaña.
- Definición de los valores comerciales definitivos de cada campaña, incluidos los rangos de fechas de compra.
- Estructura y campos SQL finales; `score_events` como opción para movimientos de puntos.
- Almacenamiento privado de tickets y política de retención/eliminación.
- Estrategia definitiva de autenticación y sesiones para producción; proveedor SMTP y recuperación de contraseña.
- Reglas específicas de duplicados, umbrales de autoaprobación y límites de archivo.
- Manejo de periodo si un ticket se sube cerca del cierre y se valida después.
- Tratamiento de empate exacto también en tiempo, si llegara a ocurrir.
- Qué ocurre con una trivia interrumpida por desconexión o abandono.
- Comportamiento de campañas con puntos por compra y trivia combinados; no asumir simultaneidad sin requerimiento.
- Presentación administrativa de las clasificaciones, puntuaciones, señales, detalles de fraude y advertencias de procesamiento OCR durante A6.
  - Traducción de las señales de Veryfi al español.
  - Agrupación de señales equivalentes, como `digital background` y su alias heredado `screenshot`, sin modificar la respuesta OCR original.
  - Tratamiento de señales desconocidas o incorporadas posteriormente por Veryfi.
- Definición de medidas de seguridad para el acceso administrativo a archivos PDF con advertencias de posible contenido malicioso.
- Revisión de la configuración de detección de fraude de Veryfi antes de utilizarla en campañas comerciales.
  - Alcance de la configuración de señales cuando distintas campañas utilizan una misma cuenta de Veryfi.
  - Tratamiento de comprobantes electrónicos legítimos según las condiciones de participación.
  - Posibles efectos de las señales de duplicidad entre campañas.
- Evaluación futura de Veryfi Lens, identificación de dispositivos, frecuencia de envíos y configuración individual de señales de fraude.

## Regla de actualización

Cuando el usuario confirme una decisión nueva, moverla a **Confirmadas**, registrar su efecto y evitar contradicciones con `PROJECT_CONTEXT.md`, `ARCHITECTURE.md` e `IMPLEMENTATION_PLAN.md`.
