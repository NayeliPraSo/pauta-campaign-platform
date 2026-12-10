import { test } from "node:test";
import assert from "node:assert/strict";
import { extractVeryfiFraudDecision } from "./veryfiFraud";

/**
 * Pruebas unitarias de la extracción de la clasificación
 * de fraude proporcionada por Veryfi.
 *
 * Se utilizan respuestas simuladas para comprobar el contrato
 * interno sin realizar solicitudes a Veryfi ni acceder
 * a la base de datos.
 */

/**
 * Construye una respuesta simulada de Veryfi con una
 * clasificación de fraude determinada.
 */
function createDocument(decision: unknown) {
  return {
    meta: {
      fraud: {
        decision,
      },
    },
  };
}

// Clasificaciones reconocidas por la plataforma.

test("reconoce la clasificación Not Fraud", () => {
  assert.equal(
    extractVeryfiFraudDecision(createDocument("Not Fraud")),
    "Not Fraud"
  );
});

test("reconoce la clasificación Fraud", () => {
  assert.equal(
    extractVeryfiFraudDecision(createDocument("Fraud")),
    "Fraud"
  );
});

test("reconoce la clasificación Requires Review", () => {
  assert.equal(
    extractVeryfiFraudDecision(createDocument("Requires Review")),
    "Requires Review"
  );
});

// Clasificaciones desconocidas o inválidas.

test("devuelve null para clasificaciones desconocidas", () => {
  assert.equal(
    extractVeryfiFraudDecision(createDocument("Unknown")),
    null
  );
});

test("devuelve null cuando las mayúsculas no coinciden", () => {
  assert.equal(
    extractVeryfiFraudDecision(createDocument("fraud")),
    null
  );
});

test("devuelve null cuando la clasificación contiene espacios adicionales", () => {
  assert.equal(
    extractVeryfiFraudDecision(createDocument(" Fraud ")),
    null
  );
});

test("devuelve null para una clasificación vacía", () => {
  assert.equal(
    extractVeryfiFraudDecision(createDocument("")),
    null
  );
});

test("devuelve null para una clasificación nula", () => {
  assert.equal(
    extractVeryfiFraudDecision(createDocument(null)),
    null
  );
});

test("devuelve null para clasificaciones con tipos inválidos", () => {
  const invalidDecisions = [
    123,
    true,
    false,
    {},
    [],
    undefined,
  ];

  for (const decision of invalidDecisions) {
    assert.equal(
      extractVeryfiFraudDecision(createDocument(decision)),
      null
    );
  }
});

// Respuestas incompletas o con estructuras inválidas.

test("devuelve null cuando decision está ausente", () => {
  assert.equal(
    extractVeryfiFraudDecision({
      meta: {
        fraud: {},
      },
    }),
    null
  );
});

test("devuelve null cuando fraud está ausente", () => {
  assert.equal(
    extractVeryfiFraudDecision({
      meta: {},
    }),
    null
  );
});

test("devuelve null cuando fraud tiene una estructura inválida", () => {
  const invalidValues = [null, [], "Fraud", 123, true];

  for (const fraud of invalidValues) {
    assert.equal(
      extractVeryfiFraudDecision({
        meta: { fraud },
      }),
      null
    );
  }
});

test("devuelve null cuando meta está ausente", () => {
  assert.equal(
    extractVeryfiFraudDecision({}),
    null
  );
});

test("devuelve null cuando meta tiene una estructura inválida", () => {
  const invalidValues = [null, [], "meta", 123, true];

  for (const meta of invalidValues) {
    assert.equal(
      extractVeryfiFraudDecision({ meta }),
      null
    );
  }
});

test("devuelve null cuando el documento es inválido", () => {
  const invalidDocuments = [
    null,
    undefined,
    [],
    "document",
    123,
    true,
  ];

  for (const document of invalidDocuments) {
    assert.equal(
      extractVeryfiFraudDecision(document),
      null
    );
  }
});

// Independencia de las señales complementarias de Veryfi.

test("no utiliza las señales de fraude como sustituto de decision", () => {
  const document = {
    meta: {
      fraud: {
        score: 1,
        color: "red",
        types: ["generated document"],
        attribution: "Generated Document",
      },
    },
  };

  assert.equal(
    extractVeryfiFraudDecision(document),
    null
  );
});

test("prioriza decision sobre las señales complementarias", () => {
  const document = {
    meta: {
      fraud: {
        decision: "Not Fraud",
        score: 1,
        color: "red",
        types: ["digital tampering"],
      },
    },
  };

  assert.equal(
    extractVeryfiFraudDecision(document),
    "Not Fraud"
  );
});

test("no utiliza las advertencias como clasificación de fraude", () => {
  const document = {
    meta: {
      warnings: [
        {
          type: "totals_mismatch",
          message: "Los importes no coinciden.",
        },
      ],
    },
  };

  assert.equal(
    extractVeryfiFraudDecision(document),
    null
  );
});

test("conserva la clasificación cuando existen advertencias", () => {
  const document = {
    meta: {
      fraud: {
        decision: "Not Fraud",
      },
      warnings: [
        {
          type: "totals_mismatch",
          message: "Los importes no coinciden.",
        },
      ],
    },
  };

  assert.equal(
    extractVeryfiFraudDecision(document),
    "Not Fraud"
  );
});

// Conservación de la respuesta original.

test("no modifica el documento original de Veryfi", () => {
  const document = {
    id: 123456,
    meta: {
      fraud: {
        decision: "Fraud",
        score: 1,
        color: "red",
        types: ["generated document"],
      },
    },
  };

  const originalDocument = structuredClone(document);

  assert.equal(
    extractVeryfiFraudDecision(document),
    "Fraud"
  );

  assert.deepEqual(document, originalDocument);
});