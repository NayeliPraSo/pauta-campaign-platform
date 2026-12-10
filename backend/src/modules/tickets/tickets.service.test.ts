import assert from "node:assert/strict";
import { test } from "node:test";

import type { StorageService } from "../../services/storage/storage.types.js";

import {
  DuplicateTicketError,
  registerTicket,
  type RegisterTicketDependencies,
  type RegisterTicketInput,
} from "./tickets.service.js";

import type {
  TicketData,
  ValidationRule,
} from "./validation/types.js";

import { validateTicketWithDatabase } from "./validation/validateTicketWithDatabase.js";

import { calculateBufferHash } from "./utils/fileHash.js";

const input: RegisterTicketInput = {
  participantId: "15",
  fileBuffer: Buffer.from("Comprobante de prueba"),
  originalFilename: "ticket.png",
  mimeType: "image/png",
};

const createdAt = new Date("2026-10-29T12:00:00.000Z");

const createdTicket = {
  id: "100",
  participantId: "15",
  status: "pending",
  createdAt,
};

function createMockStorage() {
  const savedFiles: string[] = [];
  const deletedFiles: string[] = [];

  const storage: StorageService = {
    async save() {
      const key =
        "550e8400-e29b-41d4-a716-446655440000.png";

      savedFiles.push(key);

      return { key };
    },

    async delete(key) {
      deletedFiles.push(key);
    },
  };

  return {
    storage,
    savedFiles,
    deletedFiles,
  };
}

test("Registra un ticket válido y conserva sus metadatos", async () => {
  const mock = createMockStorage();

  let receivedInput:
    | Parameters<
        NonNullable<RegisterTicketDependencies["insertTicket"]>
      >[0]
    | undefined;

  const result = await registerTicket(input, {
    findDuplicate: async () => null,
    storage: mock.storage,

    insertTicket: async (ticketInput) => {
      receivedInput = ticketInput;
      return createdTicket;
    },

    processDocument: async () => ({
      id: 12345,
      vendor: null,
      total: 250,
    }),

    saveOcrResult: async () => {},
    getActiveRules: async () => [],
    recordDecision: async () => {},
  });

  assert.deepEqual(result, {
    ...createdTicket,
    status: "requires_review",
    ocrStatus: "processed",
    rejectionRuleTypes: [],
  });

  assert.deepEqual(receivedInput, {
    participantId: "15",
    originalFilename: "ticket.png",
    filePath:
      "550e8400-e29b-41d4-a716-446655440000.png",
    mimeType: "image/png",
    fileHash: calculateBufferHash(input.fileBuffer),
  });

  assert.equal(mock.savedFiles.length, 1);
  assert.equal(mock.deletedFiles.length, 0);
});

test("Rechaza un duplicado sin guardar el archivo", async () => {
  const mock = createMockStorage();

  let insertCalled = false;
  let processCalled = false;

  await assert.rejects(
    registerTicket(input, {
      findDuplicate: async () => ({
        id: "99",
        status: "rejected",
      }),

      storage: mock.storage,

      insertTicket: async () => {
        insertCalled = true;
        return createdTicket;
      },

      processDocument: async () => {
        processCalled = true;
        return { id: 12345 };
      },
    }),
    DuplicateTicketError,
  );

  assert.equal(mock.savedFiles.length, 0);
  assert.equal(mock.deletedFiles.length, 0);
  assert.equal(insertCalled, false);
  assert.equal(processCalled, false);
});

test("Elimina el archivo ante un duplicado concurrente", async () => {
  const mock = createMockStorage();

  const databaseError = Object.assign(
    new Error("Violación de índice único"),
    {
      code: "23505",
      constraint: "tickets_file_hash_unique",
    },
  );

  let processCalled = false;

  await assert.rejects(
    registerTicket(input, {
      findDuplicate: async () => null,
      storage: mock.storage,

      insertTicket: async () => {
        throw databaseError;
      },

      processDocument: async () => {
        processCalled = true;
        return { id: 12345 };
      },
    }),
    DuplicateTicketError,
  );

  assert.equal(mock.savedFiles.length, 1);
  assert.deepEqual(
    mock.deletedFiles,
    mock.savedFiles,
  );
  assert.equal(processCalled, false);
});

test("Elimina el archivo si falla PostgreSQL", async () => {
  const mock = createMockStorage();
  const databaseError = new Error("PostgreSQL no disponible");

  let processCalled = false;

  await assert.rejects(
    registerTicket(input, {
      findDuplicate: async () => null,
      storage: mock.storage,

      insertTicket: async () => {
        throw databaseError;
      },

      processDocument: async () => {
        processCalled = true;
        return { id: 12345 };
      },
    }),
    (error: unknown) => error === databaseError,
  );

  assert.deepEqual(
    mock.deletedFiles,
    mock.savedFiles,
  );
  assert.equal(processCalled, false);
});

test("No inserta el ticket si falla el almacenamiento", async () => {
  const storageError = new Error(
    "No fue posible guardar el archivo",
  );

  let insertCalled = false;
  let processCalled = false;

  await assert.rejects(
    registerTicket(input, {
      findDuplicate: async () => null,

      storage: {
        async save() {
          throw storageError;
        },

        async delete() {},
      },

      insertTicket: async () => {
        insertCalled = true;
        return createdTicket;
      },

      processDocument: async () => {
        processCalled = true;
        return { id: 12345 };
      },
    }),
    (error: unknown) => error === storageError,
  );

  assert.equal(insertCalled, false);
  assert.equal(processCalled, false);
});

test("Conserva el error original cuando falla la limpieza", async () => {
  const databaseError = new Error("Error de PostgreSQL");
  const cleanupError = new Error("Error al eliminar archivo");

  const originalConsoleError = console.error;
  const loggedErrors: unknown[][] = [];

  console.error = (...args: unknown[]) => {
    loggedErrors.push(args);
  };

  try {
    await assert.rejects(
      registerTicket(input, {
        findDuplicate: async () => null,

        storage: {
          async save() {
            return {
              key: "550e8400-e29b-41d4-a716-446655440000.png",
            };
          },

          async delete() {
            throw cleanupError;
          },
        },

        insertTicket: async () => {
          throw databaseError;
        },
      }),
      (error: unknown) => error === databaseError,
    );

    assert.equal(loggedErrors.length, 1);
    assert.equal(loggedErrors[0][1], cleanupError);
  } finally {
    console.error = originalConsoleError;
  }
});

test("Guarda los datos OCR devueltos por Veryfi", async () => {
  const mock = createMockStorage();

  const ocrDocument = {
    id: 12345,
    vendor: {
      name: "Comercio de prueba",
    },
    total: 250,
    is_duplicate: false,
  };

  let receivedOcr:
    | Parameters<
        NonNullable<RegisterTicketDependencies["saveOcrResult"]>
      >[0]
    | undefined;

  const result = await registerTicket(input, {
    findDuplicate: async () => null,
    storage: mock.storage,
    insertTicket: async () => createdTicket,

    processDocument: async () => ocrDocument,

    saveOcrResult: async (ocrInput) => {
      receivedOcr = ocrInput;
    },
    getActiveRules: async () => [],
    recordDecision: async () => {},
  });

  assert.deepEqual(receivedOcr, {
    ticketId: "100",
    veryfiDocumentId: 12345,
    ocrData: ocrDocument,
    normalizedData: {
      merchant_name: "Comercio de prueba",
      purchase_date: null,
      total_amount: 250,
      currency: null,
      products: [],
    },
  });

  assert.equal(result.ocrStatus, "processed");
  assert.equal(result.status, "requires_review");
  assert.equal(mock.deletedFiles.length, 0);
});

test("Conserva el ticket cuando Veryfi falla", async () => {
  const mock = createMockStorage();
  let saveOcrCalled = false;

  const result = await registerTicket(input, {
    findDuplicate: async () => null,
    storage: mock.storage,
    insertTicket: async () => createdTicket,

    processDocument: async () => {
      throw new Error("Veryfi no disponible");
    },

    saveOcrResult: async () => {
      saveOcrCalled = true;
    },
  });

  assert.deepEqual(result, {
    ...createdTicket,
    ocrStatus: "pending",
  });

  assert.equal(saveOcrCalled, false);
  assert.equal(mock.savedFiles.length, 1);
  assert.equal(mock.deletedFiles.length, 0);
});

test("Conserva el ticket cuando falla el guardado OCR", async () => {
  const mock = createMockStorage();

  const result = await registerTicket(input, {
    findDuplicate: async () => null,
    storage: mock.storage,
    insertTicket: async () => createdTicket,

    processDocument: async () => ({
      id: 12345,
    }),

    saveOcrResult: async () => {
      throw new Error("PostgreSQL no disponible");
    },
  });

  assert.deepEqual(result, {
    ...createdTicket,
    ocrStatus: "pending",
  });

  assert.equal(mock.savedFiles.length, 1);
  assert.equal(mock.deletedFiles.length, 0);
});

test("No guarda OCR si Veryfi devuelve un ID inválido", async () => {
  const mock = createMockStorage();
  let saveOcrCalled = false;

  const result = await registerTicket(input, {
    findDuplicate: async () => null,
    storage: mock.storage,
    insertTicket: async () => createdTicket,

    processDocument: async () => ({
      id: null,
    }),

    saveOcrResult: async () => {
      saveOcrCalled = true;
    },
  });

  assert.equal(result.ocrStatus, "pending");
  assert.equal(saveOcrCalled, false);
  assert.equal(mock.savedFiles.length, 1);
  assert.equal(mock.deletedFiles.length, 0);
});

// Pruebas de integración de la validación automática.
for (const status of ["approved", "rejected", "requires_review"] as const) {
  test(`Registra una decisión automática: ${status}`, async () => {
    const mock = createMockStorage();
    let receivedDecision:
      | Parameters<NonNullable<RegisterTicketDependencies["recordDecision"]>>[0]
      | undefined;

    const result = await registerTicket(input, {
      findDuplicate: async () => null,
      storage: mock.storage,
      insertTicket: async () => createdTicket,
      processDocument: async () => ({ id: 12345, total: 250, is_duplicate: false }),
      saveOcrResult: async () => {},
      getActiveRules: async () => [],
      validateRules: async (ticketData, _rules, _findDuplicate, currentTicketId) => {
        assert.equal(currentTicketId, createdTicket.id);
        assert.equal(ticketData.file_hash, calculateBufferHash(input.fileBuffer));
        return { status, results: [] };
      },
      recordDecision: async (decision) => { receivedDecision = decision; },
    });

    assert.equal(result.status, status);
    assert.equal(result.ocrStatus, "processed");
    assert.equal(receivedDecision?.ticketId, createdTicket.id);
    assert.equal(receivedDecision?.status, status);
    assert.ok(receivedDecision?.reason);
    assert.equal(mock.deletedFiles.length, 0);
  });
}

test("Conserva el OCR procesado si falla la validación automática", async () => {
  const mock = createMockStorage();
  let decisionCalled = false;
  const result = await registerTicket(input, {
    findDuplicate: async () => null,
    storage: mock.storage,
    insertTicket: async () => createdTicket,
    processDocument: async () => ({ id: 12345, total: 250 }),
    saveOcrResult: async () => {},
    getActiveRules: async () => { throw new Error("No fue posible consultar las reglas"); },
    recordDecision: async () => { decisionCalled = true; },
  });
  assert.equal(result.status, "pending");
  assert.equal(result.ocrStatus, "processed");
  assert.equal(decisionCalled, false);
  assert.equal(mock.deletedFiles.length, 0);
});

const duplicateRule: ValidationRule = {
  id: "5",
  rule_type: "duplicate_ticket",
  configuration: {},
  failure_action: "rejected",
  is_enabled: true,
};

const duplicateScenarios = [
  { veryfiStatus: "not_duplicate", existingTicketId: null, expectedStatus: "approved" },
  { veryfiStatus: "duplicate", existingTicketId: "99", expectedStatus: "rejected" },
  { veryfiStatus: "requires_review", existingTicketId: null, expectedStatus: "requires_review" },
  { veryfiStatus: "duplicate", existingTicketId: createdTicket.id, expectedStatus: "requires_review" },
] as const;

for (const scenario of duplicateScenarios) {
  test(`Evalúa duplicados Veryfi: ${scenario.veryfiStatus}, ticket ${scenario.existingTicketId ?? "ninguno"}`, async () => {
    const mock = createMockStorage();
    const lookupCalls: Array<{ fileHash: string; excludeTicketId?: string }> = [];
    let receivedDecision:
      | Parameters<NonNullable<RegisterTicketDependencies["recordDecision"]>>[0]
      | undefined;

    const result = await registerTicket(input, {
      findDuplicate: async (fileHash, excludeTicketId) => {
        lookupCalls.push({ fileHash, excludeTicketId });
        return null;
      },
      storage: mock.storage,
      insertTicket: async () => createdTicket,
      processDocument: async () => ({ id: 12345, total: 250 }),
      saveOcrResult: async () => {},
      getActiveRules: async () => [duplicateRule],
      validateVeryfiDuplicate: async () => ({
        status: scenario.veryfiStatus,
        original_document_id: scenario.existingTicketId === null ? null : 12345,
        existing_ticket_id: scenario.existingTicketId,
        reason: "Resultado Veryfi simulado.",
      }),
      recordDecision: async (decision) => { receivedDecision = decision; },
    });

    assert.equal(result.status, scenario.expectedStatus);
    assert.equal(result.ocrStatus, "processed");
    assert.equal(receivedDecision?.status, scenario.expectedStatus);
    assert.deepEqual(lookupCalls, [
      { fileHash: calculateBufferHash(input.fileBuffer), excludeTicketId: undefined },
      { fileHash: calculateBufferHash(input.fileBuffer), excludeTicketId: createdTicket.id },
    ]);
    assert.equal(mock.deletedFiles.length, 0);
  });
}
// Regla de detección de fraude utilizada en las pruebas del servicio.
const fraudRule: ValidationRule = {
  id: "6",
  rule_type: "fraud_detection",
  configuration: {},
  failure_action: "requires_review",
  is_enabled: true,
};

// Escenarios para comprobar la extracción de la clasificación,
// la evaluación del motor y el registro de la decisión automática.
const fraudScenarios = [
  {
    name: "Not Fraud",
    fraud: { decision: "Not Fraud" },
    failureAction: "requires_review",
    expectedDecision: "Not Fraud",
    expectedPassed: true,
    expectedStatus: "approved",
  },
  {
    name: "Fraud con acción rejected",
    fraud: { decision: "Fraud" },
    failureAction: "rejected",
    expectedDecision: "Fraud",
    expectedPassed: false,
    expectedStatus: "rejected",
  },
  {
    name: "Fraud con acción requires_review",
    fraud: { decision: "Fraud" },
    failureAction: "requires_review",
    expectedDecision: "Fraud",
    expectedPassed: false,
    expectedStatus: "requires_review",
  },
  {
    name: "Requires Review con acción rejected",
    fraud: { decision: "Requires Review" },
    failureAction: "rejected",
    expectedDecision: "Requires Review",
    expectedPassed: null,
    expectedStatus: "requires_review",
  },
  {
    name: "Requires Review con acción requires_review",
    fraud: { decision: "Requires Review" },
    failureAction: "requires_review",
    expectedDecision: "Requires Review",
    expectedPassed: null,
    expectedStatus: "requires_review",
  },
  {
    name: "clasificación ausente",
    fraud: {},
    failureAction: "rejected",
    expectedDecision: null,
    expectedPassed: null,
    expectedStatus: "requires_review",
  },
  {
    name: "clasificación desconocida",
    fraud: { decision: "Unknown" },
    failureAction: "rejected",
    expectedDecision: null,
    expectedPassed: null,
    expectedStatus: "requires_review",
  },
  {
    name: "señales complementarias sin clasificación",
    fraud: {
      score: 1,
      color: "red",
      types: ["generated document"],
    },
    failureAction: "rejected",
    expectedDecision: null,
    expectedPassed: null,
    expectedStatus: "requires_review",
  },
  {
    name: "Not Fraud con señales complementarias y advertencias",
    fraud: {
      decision: "Not Fraud",
      score: 1,
      color: "red",
      types: ["digital background"],
    },
    failureAction: "rejected",
    expectedDecision: "Not Fraud",
    expectedPassed: true,
    expectedStatus: "approved",
  },
] as const;

for (const scenario of fraudScenarios) {
  test(`Evalúa fraude Veryfi: ${scenario.name}`, async () => {
    const mock = createMockStorage();

    const configuredFraudRule: ValidationRule = {
      ...fraudRule,
      failure_action: scenario.failureAction,
    };

    const ocrDocument = {
      id: 12345,
      total: 250,
      meta: {
        fraud: {
          ...scenario.fraud,
        },
        warnings: [
          {
            message: "Advertencia OCR simulada.",
            type: "totals_mismatch",
          },
        ],
      },
    };

    const originalDocument = structuredClone(ocrDocument);

    let processCalls = 0;

    let receivedTicketData: TicketData | undefined;

    let receivedOcr:
      | Parameters<
          NonNullable<RegisterTicketDependencies["saveOcrResult"]>
        >[0]
      | undefined;

    let receivedDecision:
      | Parameters<
          NonNullable<RegisterTicketDependencies["recordDecision"]>
        >[0]
      | undefined;

    const result = await registerTicket(input, {
      findDuplicate: async () => null,
      storage: mock.storage,
      insertTicket: async () => createdTicket,

      processDocument: async () => {
        processCalls++;
        return ocrDocument;
      },

      saveOcrResult: async (ocrInput) => {
        receivedOcr = ocrInput;
      },

      getActiveRules: async () => [configuredFraudRule],

      // Capturar los datos y ejecutar el motor de validación real.
      validateRules: async (
        ticketData,
        activeRules,
        findDuplicate,
        currentTicketId,
      ) => {
        receivedTicketData = structuredClone(ticketData);

        return validateTicketWithDatabase(
          ticketData,
          activeRules,
          findDuplicate,
          currentTicketId,
        );
      },

      recordDecision: async (decision) => {
        receivedDecision = decision;
      },
    });

    // Verificar la clasificación entregada al motor.
    assert.equal(
      receivedTicketData?.veryfi_fraud_decision,
      scenario.expectedDecision,
    );

    // Verificar el estado final del comprobante.
    assert.equal(result.status, scenario.expectedStatus);
    assert.equal(result.ocrStatus, "processed");

    // Verificar la conservación de la respuesta OCR original.
    assert.deepEqual(receivedOcr?.ocrData, originalDocument);
    assert.deepEqual(ocrDocument, originalDocument);

    // La clasificación no forma parte de los campos
    // comerciales normalizados que se guardan en PostgreSQL.
    assert.ok(receivedOcr?.normalizedData);
    assert.equal(
      Object.hasOwn(
        receivedOcr.normalizedData,
        "veryfi_fraud_decision",
      ),
      false,
    );

    // Verificar la decisión automática y su auditoría.
    assert.ok(receivedDecision);
    assert.equal(receivedDecision.ticketId, createdTicket.id);
    assert.equal(receivedDecision.status, scenario.expectedStatus);
    assert.ok(receivedDecision.reason);

    // Verificar los motivos determinantes del rechazo.
    const expectedRejectionRuleTypes =
      scenario.expectedStatus === "rejected"
        ? ["fraud_detection"]
        : [];

    assert.deepEqual(result.rejectionRuleTypes, expectedRejectionRuleTypes);
    assert.deepEqual(receivedDecision.metadata?.rejectionRuleTypes, expectedRejectionRuleTypes);

    const auditResults = receivedDecision.metadata?.results;

    assert.ok(Array.isArray(auditResults));
    assert.equal(auditResults.length, 1);
    assert.equal(auditResults[0]?.rule_id, fraudRule.id);
    assert.equal(auditResults[0]?.rule_type, "fraud_detection");
    assert.equal(auditResults[0]?.passed, scenario.expectedPassed);
    assert.ok(auditResults[0]?.reason);

    // Cuando fraude determina un rechazo o una revisión,
    // su motivo debe formar parte de la decisión automática.
    if (scenario.expectedStatus !== "approved") {
      assert.equal(
        receivedDecision.reason,
        auditResults[0]?.reason,
      );
    }

    // No realizar solicitudes OCR adicionales ni eliminar el archivo.
    assert.equal(processCalls, 1);
    assert.equal(mock.savedFiles.length, 1);
    assert.equal(mock.deletedFiles.length, 0);
  });
}
// Una clasificación desfavorable no debe afectar la validación
// cuando la campaña tiene deshabilitada la regla de fraude.
test("No incorpora la clasificación de fraude cuando la regla está deshabilitada", async () => {
  const mock = createMockStorage();

  const disabledFraudRule: ValidationRule = {
    ...fraudRule,
    failure_action: "rejected",
    is_enabled: false,
  };

  const ocrDocument = {
    id: 12345,
    total: 250,
    meta: {
      fraud: {
        decision: "Fraud",
        score: 1,
        color: "red",
        types: ["generated document"],
      },
    },
  };

  let receivedTicketData: TicketData | undefined;

  let receivedOcr:
    | Parameters<
        NonNullable<RegisterTicketDependencies["saveOcrResult"]>
      >[0]
    | undefined;

  let receivedDecision:
    | Parameters<
        NonNullable<RegisterTicketDependencies["recordDecision"]>
      >[0]
    | undefined;

  const result = await registerTicket(input, {
    findDuplicate: async () => null,
    storage: mock.storage,
    insertTicket: async () => createdTicket,
    processDocument: async () => ocrDocument,

    saveOcrResult: async (ocrInput) => {
      receivedOcr = ocrInput;
    },

    getActiveRules: async () => [
      duplicateRule,
      disabledFraudRule,
    ],

    validateVeryfiDuplicate: async () => ({
      status: "not_duplicate",
      original_document_id: null,
      existing_ticket_id: null,
      reason: "No se encontraron duplicados.",
    }),

    validateRules: async (
      ticketData,
      activeRules,
      findDuplicate,
      currentTicketId,
    ) => {
      receivedTicketData = structuredClone(ticketData);

      return validateTicketWithDatabase(
        ticketData,
        activeRules,
        findDuplicate,
        currentTicketId,
      );
    },

    recordDecision: async (decision) => {
      receivedDecision = decision;
    },
  });

  assert.equal(result.status, "approved");
  assert.equal(result.ocrStatus, "processed");

  // La clasificación no debe incorporarse a los datos de validación.
  assert.ok(receivedTicketData);
  assert.equal(
    Object.hasOwn(receivedTicketData, "veryfi_fraud_decision"),
    false,
  );

  // La evidencia original debe conservarse incluso con fraude deshabilitado.
  assert.deepEqual(receivedOcr?.ocrData, ocrDocument);

  // Únicamente debe registrarse el resultado de la regla habilitada.
  const auditResults = receivedDecision?.metadata?.results;

  assert.ok(Array.isArray(auditResults));
  assert.equal(auditResults.length, 1);
  assert.equal(auditResults[0]?.rule_type, "duplicate_ticket");
  assert.equal(auditResults[0]?.passed, true);
  assert.equal(receivedDecision?.status, "approved");
  assert.equal(mock.deletedFiles.length, 0);
});
// Escenarios combinados para comprobar la independencia
// de las reglas de fraude y duplicados.
const fraudAndDuplicateScenarios = [
  {
    name: "sin fraude ni duplicados",
    fraudDecision: "Not Fraud",
    failureAction: "rejected",
    duplicateStatus: "not_duplicate",
    existingTicketId: null,
    expectedFraudPassed: true,
    expectedDuplicatePassed: true,
    expectedStatus: "approved",
  },
  {
    name: "fraude sin duplicados",
    fraudDecision: "Fraud",
    failureAction: "rejected",
    duplicateStatus: "not_duplicate",
    existingTicketId: null,
    expectedFraudPassed: false,
    expectedDuplicatePassed: true,
    expectedStatus: "rejected",
  },
  {
    name: "duplicado con Not Fraud",
    fraudDecision: "Not Fraud",
    failureAction: "rejected",
    duplicateStatus: "duplicate",
    existingTicketId: "99",
    expectedFraudPassed: true,
    expectedDuplicatePassed: false,
    expectedStatus: "rejected",
  },
  {
    name: "rechazo por duplicado y revisión por fraude",
    fraudDecision: "Requires Review",
    failureAction: "rejected",
    duplicateStatus: "duplicate",
    existingTicketId: "99",
    expectedFraudPassed: null,
    expectedDuplicatePassed: false,
    expectedStatus: "rejected",
  },
  {
    name: "rechazo por fraude y revisión por duplicados",
    fraudDecision: "Fraud",
    failureAction: "rejected",
    duplicateStatus: "requires_review",
    existingTicketId: null,
    expectedFraudPassed: false,
    expectedDuplicatePassed: null,
    expectedStatus: "rejected",
  },
] as const;

for (const scenario of fraudAndDuplicateScenarios) {
  test(`Evalúa fraude y duplicados: ${scenario.name}`, async () => {
    const mock = createMockStorage();

    const configuredFraudRule: ValidationRule = {
      ...fraudRule,
      failure_action: scenario.failureAction,
    };

    const ocrDocument = {
      id: 12345,
      total: 250,
      meta: {
        fraud: {
          decision: scenario.fraudDecision,
        },
      },
    };

    let receivedTicketData: TicketData | undefined;
    let duplicateValidationCalls = 0;
    let processCalls = 0;

    let receivedDecision:
      | Parameters<
          NonNullable<RegisterTicketDependencies["recordDecision"]>
        >[0]
      | undefined;

    const result = await registerTicket(input, {
      findDuplicate: async () => null,
      storage: mock.storage,
      insertTicket: async () => createdTicket,

      processDocument: async () => {
        processCalls++;
        return ocrDocument;
      },

      saveOcrResult: async () => {},

      getActiveRules: async () => [
        duplicateRule,
        configuredFraudRule,
      ],

      validateVeryfiDuplicate: async (document) => {
        duplicateValidationCalls++;
        assert.equal(document, ocrDocument);

        return {
          status: scenario.duplicateStatus,
          original_document_id:
            scenario.existingTicketId === null ? null : 54321,
          existing_ticket_id: scenario.existingTicketId,
          reason: "Resultado Veryfi simulado.",
        };
      },

      validateRules: async (
        ticketData,
        activeRules,
        findDuplicate,
        currentTicketId,
      ) => {
        receivedTicketData = structuredClone(ticketData);

        return validateTicketWithDatabase(
          ticketData,
          activeRules,
          findDuplicate,
          currentTicketId,
        );
      },

      recordDecision: async (decision) => {
        receivedDecision = decision;
      },
    });

    // Ambas evaluaciones deben llegar al motor de validación.
    assert.equal(
      receivedTicketData?.veryfi_fraud_decision,
      scenario.fraudDecision,
    );

    assert.equal(
      receivedTicketData?.veryfi_duplicate_status,
      scenario.duplicateStatus,
    );

    assert.equal(result.status, scenario.expectedStatus);
    assert.equal(result.ocrStatus, "processed");
    assert.equal(receivedDecision?.status, scenario.expectedStatus);

    // Conservar los resultados de ambas reglas en la auditoría.
    const auditResults = receivedDecision?.metadata?.results;

    assert.ok(Array.isArray(auditResults));
    assert.equal(auditResults.length, 2);

    const duplicateResult = auditResults.find(
      (item) => item.rule_type === "duplicate_ticket",
    );

    const fraudResult = auditResults.find(
      (item) => item.rule_type === "fraud_detection",
    );

    assert.ok(duplicateResult);
    assert.ok(fraudResult);

    assert.equal(
      duplicateResult.passed,
      scenario.expectedDuplicatePassed,
    );

    assert.equal(
      fraudResult.passed,
      scenario.expectedFraudPassed,
    );

    // El motivo de rechazo debe incluir únicamente las reglas
    // que determinan dicho rechazo, sin perder los demás resultados.
    if (scenario.expectedStatus === "rejected") {
      const expectedReason = auditResults
        .filter((item) => item.passed === false)
        .map((item) => item.reason)
        .join(" ");

      assert.equal(receivedDecision?.reason, expectedReason);
    }

    assert.equal(processCalls, 1);
    assert.equal(duplicateValidationCalls, 1);
    assert.equal(mock.deletedFiles.length, 0);
  });
}
// Si Veryfi falla, la detección de fraude no debe ejecutarse
// ni generar una decisión automática sin evidencia OCR.
test("Conserva el ticket pendiente si falla el OCR con fraude habilitado", async () => {
  const mock = createMockStorage();

  let saveOcrCalled = false;
  let getActiveRulesCalled = false;
  let validateRulesCalled = false;
  let recordDecisionCalled = false;

  const result = await registerTicket(input, {
    findDuplicate: async () => null,
    storage: mock.storage,
    insertTicket: async () => createdTicket,

    processDocument: async () => {
      throw new Error("Veryfi no disponible");
    },

    saveOcrResult: async () => {
      saveOcrCalled = true;
    },

    getActiveRules: async () => {
      getActiveRulesCalled = true;
      return [fraudRule];
    },

    validateRules: async () => {
      validateRulesCalled = true;

      throw new Error(
        "No se debe ejecutar la validación sin OCR.",
      );
    },

    recordDecision: async () => {
      recordDecisionCalled = true;
    },
  });

  assert.deepEqual(result, {
    ...createdTicket,
    ocrStatus: "pending",
  });

  assert.equal(saveOcrCalled, false);
  assert.equal(getActiveRulesCalled, false);
  assert.equal(validateRulesCalled, false);
  assert.equal(recordDecisionCalled, false);
  assert.equal(mock.savedFiles.length, 1);
  assert.equal(mock.deletedFiles.length, 0);
});

// Los incumplimientos que requieren revisión no determinan el rechazo.
test("Conserva únicamente los motivos determinantes del rechazo", async () => {
  const mock = createMockStorage();
  const rules: ValidationRule[] = [
    { id: "1", rule_type: "minimum_amount", configuration: {}, failure_action: "rejected", is_enabled: true },
    { id: "3", rule_type: "required_products", configuration: {}, failure_action: "requires_review", is_enabled: true },
    { ...fraudRule, failure_action: "rejected" },
  ];

  let receivedDecision:
    | Parameters<NonNullable<RegisterTicketDependencies["recordDecision"]>>[0]
    | undefined;

  const result = await registerTicket(input, {
    findDuplicate: async () => null,
    storage: mock.storage,
    insertTicket: async () => createdTicket,
    processDocument: async () => ({ id: 12345, total: 100 }),
    saveOcrResult: async () => {},
    getActiveRules: async () => rules,
    validateRules: async () => ({
      status: "rejected",
      results: [
        { rule_id: "1", rule_type: "minimum_amount", passed: false, reason: "Importe insuficiente." },
        { rule_id: "3", rule_type: "required_products", passed: false, reason: "Productos insuficientes." },
        { rule_id: "6", rule_type: "fraud_detection", passed: false, reason: "Clasificación Fraud." },
      ],
    }),
    recordDecision: async (decision) => { receivedDecision = decision; },
  });

  const expectedRuleTypes = ["minimum_amount", "fraud_detection"];
  assert.equal(result.status, "rejected");
  assert.deepEqual(result.rejectionRuleTypes, expectedRuleTypes);
  assert.deepEqual(receivedDecision?.metadata?.rejectionRuleTypes, expectedRuleTypes);

  // Comprobar el tipo antes de acceder a la longitud de los resultados.
  const auditResults = receivedDecision?.metadata?.results;
  assert.ok(Array.isArray(auditResults));
  assert.equal(auditResults.length, 3);
});
