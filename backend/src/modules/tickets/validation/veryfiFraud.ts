import type { VeryfiFraudDecision } from "./types";

/**
 * Comprueba que un valor sea un objeto válido para consultar
 * sus propiedades de manera segura.
 *
 * Excluye valores nulos, arreglos y tipos primitivos.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

/**
 * Extrae la clasificación de fraude de la respuesta original
 * de Veryfi mediante la propiedad meta.fraud.decision.
 *
 * Aunque el SDK declara esta propiedad como una cadena de texto,
 * únicamente se aceptan las clasificaciones reconocidas por
 * la plataforma.
 *
 * Las respuestas incompletas, inválidas o con clasificaciones
 * desconocidas devuelven null para permitir su revisión manual.
 *
 * Esta función no modifica el documento original ni realiza
 * solicitudes adicionales a Veryfi.
 */
export function extractVeryfiFraudDecision(
  document: unknown
): VeryfiFraudDecision | null {
  if (!isRecord(document)) {
    return null;
  }

  const meta = document.meta;

  if (!isRecord(meta)) {
    return null;
  }

  const fraud = meta.fraud;

  if (!isRecord(fraud)) {
    return null;
  }

  const decision = fraud.decision;

  switch (decision) {
    case "Not Fraud":
    case "Fraud":
    case "Requires Review":
      return decision;

    default:
      return null;
  }
}