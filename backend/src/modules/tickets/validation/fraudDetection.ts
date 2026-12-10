import type {
  ValidationRule,
  TicketData,
  RuleValidationResult,
} from "./types";

/**
 * Evalúa la clasificación de fraude proporcionada por Veryfi
 * mediante la regla fraud_detection.
 *
 * La evaluación utiliza exclusivamente la clasificación extraída
 * de meta.fraud.decision, sin considerar puntuaciones, colores,
 * señales complementarias ni advertencias.
 *
 * El estado final del comprobante será determinado por el motor
 * de validación, considerando la acción configurada para la regla
 * y los resultados de las demás reglas habilitadas.
 */
export function validateFraudDetection(
  rule: ValidationRule,
  ticket: TicketData,
): RuleValidationResult {
  const result = (
    passed: boolean | null,
    reason: string,
  ): RuleValidationResult => ({
    rule_id: rule.id,
    rule_type: rule.rule_type,
    passed,
    reason,
  });

  // Verificar que el evaluador reciba el tipo de regla correcto.
  if (rule.rule_type !== "fraud_detection") {
    return result(
      null,
      "El tipo de regla no corresponde.",
    );
  }

  // Evaluar exclusivamente la clasificación reconocida de Veryfi.
  switch (ticket.veryfi_fraud_decision) {
    case "Not Fraud":
      return result(
        true,
        "Veryfi clasificó el comprobante como Not Fraud.",
      );

    case "Fraud":
      return result(
        false,
        "Veryfi clasificó el comprobante como Fraud.",
      );

    case "Requires Review":
      return result(
        null,
        "La clasificación de fraude de Veryfi requiere revisión manual.",
      );

    default:
      return result(
        null,
        "No se dispone de una clasificación de fraude válida de Veryfi.",
      );
  }
}