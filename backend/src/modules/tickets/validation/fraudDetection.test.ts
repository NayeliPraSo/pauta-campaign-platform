import { test } from "node:test";
import assert from "node:assert/strict";
import { validateFraudDetection } from "./fraudDetection";
import type {
  TicketData,
  ValidationRule,
  VeryfiFraudDecision,
} from "./types";

/**
 * Pruebas unitarias del evaluador de la regla fraud_detection.
 *
 * Comprueban la interpretación de las clasificaciones de Veryfi
 * y la independencia del evaluador respecto a la acción
 * configurada para la regla.
 *
 * No requieren acceso a PostgreSQL ni solicitudes a Veryfi.
 */

/**
 * Construye una regla de fraude con valores predeterminados
 * y permite modificar sus propiedades para cada escenario.
 */
function createRule(
  overrides: Partial<ValidationRule> = {},
): ValidationRule {
  return {
    id: "6",
    rule_type: "fraud_detection",
    configuration: {},
    failure_action: "requires_review",
    is_enabled: true,
    ...overrides,
  };
}

// Clasificaciones reconocidas por la plataforma.

test("cumple la regla cuando Veryfi clasifica el comprobante como Not Fraud", () => {
  const result = validateFraudDetection(
    createRule(),
    {
      veryfi_fraud_decision: "Not Fraud",
    },
  );

  assert.equal(result.passed, true);
});

test("no cumple la regla cuando Veryfi clasifica el comprobante como Fraud", () => {
  const result = validateFraudDetection(
    createRule(),
    {
      veryfi_fraud_decision: "Fraud",
    },
  );

  assert.equal(result.passed, false);
});

test("requiere revisión cuando Veryfi devuelve Requires Review", () => {
  const result = validateFraudDetection(
    createRule(),
    {
      veryfi_fraud_decision: "Requires Review",
    },
  );

  assert.equal(result.passed, null);
});

// Clasificaciones ausentes o inválidas.

test("requiere revisión cuando la clasificación está ausente", () => {
  const result = validateFraudDetection(
    createRule(),
    {},
  );

  assert.equal(result.passed, null);
});

test("requiere revisión cuando la clasificación es nula", () => {
  const result = validateFraudDetection(
    createRule(),
    {
      veryfi_fraud_decision: null,
    },
  );

  assert.equal(result.passed, null);
});

test("requiere revisión ante clasificaciones inválidas o desconocidas", () => {
  const invalidDecisions: unknown[] = [
    "Unknown",
    "fraud",
    " Fraud ",
    "",
    123,
    true,
    {},
    [],
  ];

  for (const decision of invalidDecisions) {
    // Simular datos inválidos recibidos en tiempo de ejecución,
    // aunque no sean aceptados por el contrato de TypeScript.
    const ticket: TicketData = {
      veryfi_fraud_decision: decision as VeryfiFraudDecision,
    };

    const result = validateFraudDetection(
      createRule(),
      ticket,
    );

    assert.equal(result.passed, null);
  }
});

// Independencia de la acción configurada para la regla.

test("Fraud devuelve false cuando la acción configurada es rejected", () => {
  const result = validateFraudDetection(
    createRule({
      failure_action: "rejected",
    }),
    {
      veryfi_fraud_decision: "Fraud",
    },
  );

  assert.equal(result.passed, false);
});

test("Fraud devuelve false cuando la acción configurada es requires_review", () => {
  const result = validateFraudDetection(
    createRule({
      failure_action: "requires_review",
    }),
    {
      veryfi_fraud_decision: "Fraud",
    },
  );

  assert.equal(result.passed, false);
});

test("Requires Review devuelve null incluso cuando la acción es rejected", () => {
  const result = validateFraudDetection(
    createRule({
      failure_action: "rejected",
    }),
    {
      veryfi_fraud_decision: "Requires Review",
    },
  );

  assert.equal(result.passed, null);
});

test("una clasificación ausente devuelve null incluso cuando la acción es rejected", () => {
  const result = validateFraudDetection(
    createRule({
      failure_action: "rejected",
    }),
    {},
  );

  assert.equal(result.passed, null);
});

test("Not Fraud devuelve true incluso cuando la acción es rejected", () => {
  const result = validateFraudDetection(
    createRule({
      failure_action: "rejected",
    }),
    {
      veryfi_fraud_decision: "Not Fraud",
    },
  );

  assert.equal(result.passed, true);
});

// Contrato del resultado y conservación de los datos.

test("devuelve null cuando el tipo de regla no corresponde", () => {
  const result = validateFraudDetection(
    createRule({
      rule_type: "duplicate_ticket",
    }),
    {
      veryfi_fraud_decision: "Not Fraud",
    },
  );

  assert.equal(result.passed, null);
  assert.equal(
    result.reason,
    "El tipo de regla no corresponde.",
  );
});

test("conserva el identificador y el tipo de regla en el resultado", () => {
  const result = validateFraudDetection(
    createRule({
      id: "25",
    }),
    {
      veryfi_fraud_decision: "Fraud",
    },
  );

  assert.deepEqual(result, {
    rule_id: "25",
    rule_type: "fraud_detection",
    passed: false,
    reason: "Veryfi clasificó el comprobante como Fraud.",
  });
});

test("proporciona un motivo descriptivo para cada resultado", () => {
  const scenarios: TicketData[] = [
    { veryfi_fraud_decision: "Not Fraud" },
    { veryfi_fraud_decision: "Fraud" },
    { veryfi_fraud_decision: "Requires Review" },
    { veryfi_fraud_decision: null },
    {},
  ];

  for (const ticket of scenarios) {
    const result = validateFraudDetection(
      createRule(),
      ticket,
    );

    assert.ok(
      typeof result.reason === "string" &&
      result.reason.trim().length > 0,
    );
  }
});

test("no modifica la regla ni los datos originales del comprobante", () => {
  const rule = createRule();

  const ticket: TicketData = {
    merchant_name: "Walmart",
    total_amount: 200,
    currency: "MXN",
    veryfi_fraud_decision: "Fraud",
  };

  const originalRule = structuredClone(rule);
  const originalTicket = structuredClone(ticket);

  validateFraudDetection(rule, ticket);

  assert.deepEqual(rule, originalRule);
  assert.deepEqual(ticket, originalTicket);
});