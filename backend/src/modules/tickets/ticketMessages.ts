import type { ValidationRuleType } from "./validation/types.js";

/**
 * Mensaje público utilizado cuando no es posible identificar
 * de manera confiable las reglas que determinaron el rechazo.
 */
const DEFAULT_REJECTION_MESSAGE =
  "Tu comprobante no cumple con las reglas de participación.";

/**
 * Mensajes públicos asociados a las reglas de validación.
 *
 * Estos mensajes no exponen configuraciones internas,
 * resultados técnicos del OCR ni señales específicas de fraude.
 */
const REJECTION_MESSAGES: Record<ValidationRuleType, string> = {
  minimum_amount:
    "No cumple con el importe mínimo de compra.",

  allowed_merchants:
    "No pertenece a un comercio participante.",

  required_products:
    "No contiene los productos requeridos para participar.",

  purchase_date_range:
    "Está fuera del periodo de compra permitido.",

  duplicate_ticket:
    "Ya fue registrado anteriormente.",

  fraud_detection:
    "No superó la validación de autenticidad.",
};

/**
 * Comprueba que el valor corresponda a una regla de validación
 * con un mensaje público reconocido por la plataforma.
 */
function isSupportedRejectionRule(
  value: unknown,
): value is ValidationRuleType {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(
      REJECTION_MESSAGES,
      value,
    )
  );
}

/**
 * Genera un mensaje público a partir de las reglas que
 * determinaron el rechazo del comprobante.
 *
 * La información puede proceder de la evaluación actual
 * o de los metadatos almacenados en PostgreSQL.
 *
 * No se utilizan motivos técnicos ni configuraciones actuales
 * para reconstruir decisiones históricas.
 */
export function getTicketRejectionMessage(
  rejectionRuleTypes: unknown,
): string {
  // Utilizar el mensaje genérico cuando no existan
  // motivos determinantes válidos.
  if (
    !Array.isArray(rejectionRuleTypes) ||
    rejectionRuleTypes.length === 0 ||
    !rejectionRuleTypes.every(isSupportedRejectionRule)
  ) {
    return DEFAULT_REJECTION_MESSAGE;
  }

  // Evitar mensajes repetidos si una regla aparece
  // más de una vez entre los motivos determinantes.
  const uniqueRuleTypes = [
    ...new Set(rejectionRuleTypes),
  ];

  const messages = uniqueRuleTypes.map(
    (ruleType) => REJECTION_MESSAGES[ruleType],
  );

  // Construir un mensaje natural cuando existe
  // un único motivo de rechazo.
  if (messages.length === 1) {
    const message = messages[0];

    return (
      "Tu comprobante fue rechazado porque " +
      message.charAt(0).toLowerCase() +
      message.slice(1)
    );
  }

  // Presentar todos los motivos determinantes
  // cuando más de una regla provocó el rechazo.
  return [
    "Tu comprobante fue rechazado por los siguientes motivos:",
    ...messages.map((message) => `• ${message}`),
  ].join("\n");
}
/**
 * Recupera los tipos de reglas que determinaron el rechazo
 * a partir de los metadatos de una decisión automática.
 *
 * Para registros históricos sin motivos explícitos,
 * únicamente se recupera el motivo cuando existe una sola
 * regla incumplida y los resultados son válidos.
 */
export function getRejectionRuleTypesFromMetadata(
  metadata: unknown,
): ValidationRuleType[] {
  // Comprobar que los metadatos sean un objeto válido.
  if (
    typeof metadata !== "object" ||
    metadata === null ||
    Array.isArray(metadata)
  ) {
    return [];
  }

  const data = metadata as Record<string, unknown>;

  // Priorizar los motivos determinantes almacenados
  // explícitamente durante la evaluación automática.
  if (
    Object.prototype.hasOwnProperty.call(
      data,
      "rejectionRuleTypes",
    )
  ) {
    const ruleTypes = data.rejectionRuleTypes;

    if (
      !Array.isArray(ruleTypes) ||
      !ruleTypes.every(isSupportedRejectionRule)
    ) {
      return [];
    }

    return [...new Set(ruleTypes)];
  }

  // Recuperar los resultados de evaluaciones históricas.
  if (
    !Array.isArray(data.results) ||
    data.results.length === 0
  ) {
    return [];
  }

  const failedRuleTypes: ValidationRuleType[] = [];

  for (const result of data.results) {
    // Evitar inferencias cuando algún resultado
    // presenta una estructura inválida.
    if (
      typeof result !== "object" ||
      result === null ||
      Array.isArray(result)
    ) {
      return [];
    }

    if (
      !isSupportedRejectionRule(result.rule_type) ||
      (
        result.passed !== true &&
        result.passed !== false &&
        result.passed !== null
      )
    ) {
      return [];
    }

    // Únicamente considerar incumplimientos concluyentes.
    if (result.passed === false) {
      failedRuleTypes.push(result.rule_type);
    }
  }

  // Si existen varios incumplimientos, no es posible
  // determinar cuáles provocaron el rechazo histórico.
  return failedRuleTypes.length === 1
    ? failedRuleTypes
    : [];
}