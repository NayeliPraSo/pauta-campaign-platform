/**
 * Presentación de evidencia OCR para la revisión administrativa.
 *
 * Extrae exclusivamente datos de consulta. No evalúa reglas,
 * no cambia estados y no confía en HTML, colores ni URLs
 * proporcionados por Veryfi.
 */

import type { AdminTicketDetail } from "./adminTickets.types";

/** Objeto JSON cuyas propiedades requieren validación individual. */
type JsonRecord = Record<string, unknown>;

/** Producto para consulta; un dato ausente no equivale a cero. */
interface ProductRow {
  description: string | null;
  quantity: number | null;
  total: number | null;
}

/** Información descriptiva de una señal reportada por el proveedor. */
interface FraudDetail {
  code: string;
  description: string | null;
  reasons: {
    name: string | null;
    description: string | null;
  }[];
}

/** Validar la estructura antes de consultar las propiedades del OCR. */
function record(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

/** Aceptar únicamente texto no vacío. */
function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Conservar los números reportados, incluidos cero y decimales. */
function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Diferenciar una colección ausente de una colección vacía. */
function arrayValue(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

/**
 * Leer colecciones sin confundir datos inválidos
 * con ausencia de elementos.
 */
function collection<T>(
  value: unknown,
  parse: (item: unknown) => T[],
): T[] | null {
  const items = arrayValue(value);

  if (items === null) {
    return null;
  }

  const parsed = items.flatMap(parse);

  return items.length > 0 && parsed.length === 0 ? null : parsed;
}

/** Leer señales textuales sin convertir valores de otros tipos. */
function strings(value: unknown): string[] | null {
  return collection(value, (item) => {
    const text = stringValue(item);

    return text === null ? [] : [text];
  });
}

/** Mostrar identificadores numéricos representables con precisión. */
function documentId(value: unknown): string | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? String(value)
    : null;
}

/**
 * Leer productos para presentación.
 *
 * Los datos vigentes se obtienen del contrato administrativo.
 * Los originales se consultan únicamente como evidencia para
 * comparar una corrección, sin renormalizar el OCR.
 */
function productRows(value: unknown): ProductRow[] | null {
  return collection(value, (item) => {
    const product = record(item);

    if (!product) {
      return [];
    }

    const row = {
      description: stringValue(product.description),
      quantity: numberValue(product.quantity),
      total: numberValue(product.total),
    };

    return Object.values(row).some((field) => field !== null) ? [row] : [];
  });
}

/**
 * Presentar las clasificaciones reconocidas de Veryfi.
 *
 * No se utilizan puntuaciones ni colores del proveedor
 * para determinar una clasificación alternativa.
 */
function fraudDecision(value: unknown) {
  switch (value) {
    case "Fraud":
      return {
        label: "Posible fraude",
        tone: "danger",
        original: value,
      } as const;

    case "Not Fraud":
      return {
        label: "Sin fraude detectado",
        tone: "success",
        original: value,
      } as const;

    case "Requires Review":
      return {
        label: "Requiere revisión",
        tone: "warning",
        original: value,
      } as const;

    default:
      return {
        label: "Clasificación no disponible o desconocida",
        tone: "neutral",
        original: stringValue(value),
      } as const;
  }
}

/**
 * Traducir nombres conocidos de señales.
 *
 * Los códigos desconocidos conservan su valor original
 * para evitar atribuirles un significado incorrecto.
 */
function fraudLabel(code: string): string {
  const key = code.toLowerCase().replace(/[\s-]+/g, "_");

  switch (key) {
    case "digital_background":
      return "Fondo digital";

    case "digital_tampering":
      return "Posible manipulación digital";

    case "duplicate":
      return "Duplicidad";

    case "generated_document":
      return "Documento generado";

    case "screenshot":
      return "Captura de pantalla";

    case "not_a_document":
      return "Posible imagen que no corresponde a un documento";

    default:
      return code;
  }
}

/**
 * Recuperar los detalles descriptivos disponibles,
 * sin interpretar su gravedad.
 */
function fraudDetails(value: unknown): FraudDetail[] | null {
  const details = record(value);

  if (!details) {
    return null;
  }

  const entries = Object.entries(details);

  const parsed = entries.flatMap(([code, raw]) => {
    const detail = record(raw);

    if (!detail) {
      return [];
    }

    const reasons =
      arrayValue(detail.reasons)?.flatMap((item) => {
        const reason = record(item);

        if (!reason) {
          return [];
        }

        const name = stringValue(reason.name);
        const description = stringValue(reason.description);

        return name || description ? [{ name, description }] : [];
      }) ?? [];

    return [
      {
        code,
        description: stringValue(detail.description),
        reasons,
      },
    ];
  });

  return entries.length > 0 && parsed.length === 0 ? null : parsed;
}

/**
 * Extraer el modelo de presentación desde datos no confiables.
 *
 * La clasificación del proveedor y el estado administrativo
 * del comprobante son independientes.
 */
export function obtenerDatosOcr(
  ticket: Pick<
    AdminTicketDetail,
    "ocrData" | "veryfiDocumentId" | "products" | "correctedProducts"
  >,
) {
  const ocr = record(ticket.ocrData);
  const meta = record(ocr?.meta);
  const fraud = record(meta?.fraud);
  const review = record(meta?.fraud_review);

  const corrected = Array.isArray(ticket.correctedProducts);

  return {
    hasOcr: ocr !== null,

    decision: fraudDecision(fraud?.decision),

    fraudScore: numberValue(fraud?.score),

    ocrScore: numberValue(meta?.ocr_score),

    attribution: stringValue(fraud?.attribution),

    types: strings(fraud?.types),

    tamperedFields: strings(fraud?.digital_tampering_fields),

    details: fraudDetails(fraud?.details),

    providerReviewDecision: stringValue(review?.decision),

    providerReviewTypes: strings(review?.types),

    documentId: stringValue(ticket.veryfiDocumentId),

    duplicate: typeof ocr?.is_duplicate === "boolean" ? ocr.is_duplicate : null,

    duplicateOf: documentId(ocr?.duplicate_of),

    matches: collection(meta?.duplicates, (item) => {
      const match = record(item);

      if (!match) {
        return [];
      }

      const id = documentId(match.id);
      const score = numberValue(match.score);

      // No conservar las URLs privadas proporcionadas por Veryfi.
      return id !== null || score !== null ? [{ id, score }] : [];
    }),

    warnings: collection(meta?.warnings, (item) => {
      const warning = record(item);

      if (!warning) {
        return [];
      }

      const type = stringValue(warning.type);
      const message = stringValue(warning.message);

      return type || message ? [{ type, message }] : [];
    }),

    corrected,

    products: productRows(ticket.products),

    originalProducts: corrected ? productRows(ocr?.line_items) : null,
  };
}

/**
 * Limpiar la evidencia cuando se oculta la vista
 * o se inicia otra consulta.
 */
export function limpiarDatosOcr(root: HTMLElement): void {
  root.replaceChildren();
}

/**
 * Construir el contenido mediante nodos de texto seguros.
 *
 * Reutiliza el formateador de importes existente y evita
 * introducir HTML procedente del proveedor.
 */
export function mostrarDatosOcr(
  root: HTMLElement,
  ticket: AdminTicketDetail,
  formatAmount: (value: number | null, currency: string | null) => string,
): void {
  limpiarDatosOcr(root);

  const data = obtenerDatosOcr(ticket);
  const doc = root.ownerDocument;

  /** Crear un nodo con clases controladas y texto literal. */
  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    text?: string,
    className?: string,
  ): HTMLElementTagNameMap[K] {
    const node = doc.createElement(tag);

    if (text !== undefined) {
      node.textContent = text;
    }

    if (className) {
      node.className = className;
    }

    return node;
  }

  /** Crear una tarjeta con un encabezado semántico. */
  function card(title: string): HTMLElement {
    const section = el("section", undefined, "ocr-card");

    section.append(el("h2", title));

    root.append(section);

    return section;
  }

  /** Añadir un campo conservando los valores ausentes. */
  function field(
    parent: HTMLElement,
    label: string,
    value: string | null,
    tone?: "danger" | "success" | "warning" | "neutral",
  ): void {
    const item = el("div", undefined, "ocr-field");

    item.append(el("dt", label));

    const dd = el("dd");

    if (tone) {
      dd.append(el("span", value ?? "—", `ocr-badge ocr-${tone}`));
    } else {
      dd.textContent = value ?? "—";
    }

    item.append(dd);

    parent.append(item);
  }

  /** Crear un grupo independiente de información. */
  function group(parent: HTMLElement, title: string): HTMLElement {
    const section = el("section", undefined, "ocr-group");

    section.append(el("h3", title));

    parent.append(section);

    return section;
  }

  /** Mostrar listas de evidencia sin contenido activo. */
  function list(parent: HTMLElement, values: string[] | null): void {
    if (!values?.length) {
      parent.append(
        el(
          "p",
          values === null
            ? "Información no disponible."
            : "Sin elementos reportados.",
          "ocr-note",
        ),
      );

      return;
    }

    const ul = el("ul");

    for (const value of values) {
      ul.append(el("li", value));
    }

    parent.append(ul);
  }

  /**
   * Presentar productos sin calcular totales,
   * elegibilidad ni resultados de validación.
   */
  function products(
    parent: HTMLElement,
    rows: ProductRow[] | null,
    raw: boolean,
  ): void {
    if (!rows?.length) {
      parent.append(
        el(
          "p",
          rows === null
            ? "Información no disponible."
            : "No hay productos utilizables para mostrar.",
          "ocr-note",
        ),
      );

      return;
    }

    const container = el("div", undefined, "ocr-table-wrap");

    const table = el("table");
    const head = el("thead");
    const heading = el("tr");

    const columns = [
      "Descripción",
      "Cantidad",
      raw ? "Importe OCR" : "Importe",
    ];

    for (const name of columns) {
      const th = el("th", name);

      th.scope = "col";

      heading.append(th);
    }

    head.append(heading);
    table.append(head);

    const body = el("tbody");

    for (const item of rows) {
      const row = el("tr");

      row.append(
        el("td", item.description ?? "—"),

        el("td", item.quantity === null ? "—" : String(item.quantity)),

        el(
          "td",
          raw
            ? String(item.total ?? "—")
            : formatAmount(item.total, ticket.currency),
        ),
      );

      body.append(row);
    }

    table.append(body);
    container.append(table);
    parent.append(container);
  }

  // Presentación de productos vigentes.

  const productCard = card("Productos del comprobante");

  productCard.append(
    el(
      "p",
      data.corrected
        ? "Origen: productos corregidos administrativamente."
        : data.hasOcr
          ? "Origen: productos extraídos mediante OCR."
          : "No hay información OCR almacenada.",
      "ocr-note",
    ),
  );

  products(productCard, data.products, false);

  // Conservar la evidencia original cuando hay correcciones.

  if (data.corrected) {
    const original = group(productCard, "Productos originales (evidencia OCR)");

    original.append(
      el(
        "p",
        "Campos originales disponibles, sin normalizar ni recalcular importes.",
        "ocr-note",
      ),
    );

    products(original, data.originalProducts, true);
  }

  // Resumen del análisis de Veryfi.

  const analysis = card("Análisis de Veryfi");

  const summary = el("dl", undefined, "ocr-fields");

  field(summary, "Identificador del documento", data.documentId);

  if (!data.hasOcr) {
    analysis.append(
      summary,
      el("p", "No hay respuesta OCR disponible.", "ocr-note"),
    );

    return;
  }

  field(
    summary,
    "Clasificación de fraude",
    data.decision.label,
    data.decision.tone,
  );

  field(summary, "Clasificación original de Veryfi", data.decision.original);

  field(
    summary,
    "Puntuación de fraude",
    data.fraudScore === null ? null : String(data.fraudScore),
  );

  field(
    summary,
    "Puntuación OCR",
    data.ocrScore === null ? null : String(data.ocrScore),
  );

  field(summary, "Atribución", data.attribution);

  field(
    summary,
    "Duplicidad según Veryfi",
    data.duplicate === true
      ? "Detectada"
      : data.duplicate === false
        ? "No detectada"
        : "Información no disponible",
    data.duplicate === true
      ? "warning"
      : data.duplicate === false
        ? "success"
        : "neutral",
  );

  if (data.duplicateOf !== null) {
    field(summary, "Documento original según Veryfi", data.duplicateOf);
  }

  analysis.append(
    summary,
    el(
      "p",
      "La clasificación, las señales y las puntuaciones son evidencia de apoyo; no sustituyen la decisión administrativa.",
      "ocr-note",
    ),
  );

  // Señales de fraude.

  const signals = group(analysis, "Señales de fraude");

  list(
    signals,
    data.types?.map((code) => {
      const label = fraudLabel(code);

      return label === code ? code : `${label} (${code})`;
    }) ?? null,
  );

  // Campos identificados por posible manipulación.

  if (data.tamperedFields !== null) {
    const fields = group(analysis, "Campos señalados por Veryfi");

    list(fields, data.tamperedFields);
  }

  // Información descriptiva de las alertas.

  const details = group(analysis, "Detalles de fraude reportados");

  if (!data.details?.length) {
    list(details, data.details === null ? null : []);
  } else {
    for (const detail of data.details) {
      const item = el("div", undefined, "ocr-evidence");

      item.append(el("h4", fraudLabel(detail.code)));

      if (detail.description) {
        item.append(el("p", detail.description));
      }

      if (detail.reasons.length) {
        list(
          item,
          detail.reasons.map((reason) =>
            [reason.name, reason.description].filter(Boolean).join(": "),
          ),
        );
      }

      details.append(item);
    }
  }

  // Revisión registrada por el proveedor, si está disponible.

  if (
    data.providerReviewDecision !== null ||
    data.providerReviewTypes?.length
  ) {
    const review = group(analysis, "Revisión informada por Veryfi");

    if (data.providerReviewDecision !== null) {
      review.append(el("p", data.providerReviewDecision));
    }

    if (data.providerReviewTypes?.length) {
      list(review, data.providerReviewTypes);
    }
  }

  // Coincidencias de duplicidad sin enlaces externos.

  const matches = group(analysis, "Coincidencias de duplicidad de Veryfi");

  list(
    matches,
    data.matches?.map(
      (match) =>
        `Documento: ${match.id ?? "No disponible"} · Puntuación: ${match.score ?? "No disponible"}`,
    ) ?? null,
  );

  // Advertencias OCR independientes del análisis de fraude.

  const warnings = group(analysis, "Advertencias de procesamiento OCR");

  list(
    warnings,
    data.warnings?.map((warning) =>
      [warning.type, warning.message].filter(Boolean).join(": "),
    ) ?? null,
  );
}
