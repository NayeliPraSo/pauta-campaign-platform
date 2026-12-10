import assert from "node:assert/strict";
import { test } from "node:test";

import {
  getTicketRejectionMessage,
  getRejectionRuleTypesFromMetadata,
} from "./ticketMessages.js";

// Mensaje público de respaldo cuando no hay motivos confiables.
const defaultMessage = "Tu comprobante no cumple con las reglas de participación.";

// Comprobar los mensajes públicos de las seis reglas.
const messageScenarios = [
  ["minimum_amount", "no cumple con el importe mínimo de compra."],
  ["allowed_merchants", "no pertenece a un comercio participante."],
  ["required_products", "no contiene los productos requeridos para participar."],
  ["purchase_date_range", "está fuera del periodo de compra permitido."],
  ["duplicate_ticket", "ya fue registrado anteriormente."],
  ["fraud_detection", "no superó la validación de autenticidad."],
] as const;

for (const [rule, message] of messageScenarios) {
  test(`Genera el mensaje público de ${rule}`, () => {
    assert.equal(getTicketRejectionMessage([rule]), `Tu comprobante fue rechazado porque ${message}`);
  });
}

// Conservar el orden y evitar motivos repetidos.
test("Genera un mensaje con múltiples motivos sin repetirlos", () => {
  assert.equal(getTicketRejectionMessage(["minimum_amount", "fraud_detection", "minimum_amount"]), [
    "Tu comprobante fue rechazado por los siguientes motivos:",
    "• No cumple con el importe mínimo de compra.",
    "• No superó la validación de autenticidad.",
  ].join("\n"));
});

test("Utiliza el mensaje genérico ante motivos inválidos", () => {
  for (const value of [undefined, null, [], {}, "fraud_detection", ["unknown_rule"], ["minimum_amount", "unknown_rule"], [null]]) {
    assert.equal(getTicketRejectionMessage(value), defaultMessage);
  }
});

// Priorizar los motivos explícitos sobre los resultados históricos.
test("Recupera los motivos explícitos sin duplicados", () => {
  assert.deepEqual(getRejectionRuleTypesFromMetadata({
    rejectionRuleTypes: ["minimum_amount", "fraud_detection", "minimum_amount"],
    results: [{ rule_type: "required_products", passed: false }],
  }), ["minimum_amount", "fraud_detection"]);
});

// Recuperar únicamente incumplimientos históricos no ambiguos.
test("Recupera un único motivo de rechazo histórico", () => {
  assert.deepEqual(getRejectionRuleTypesFromMetadata({ results: [
    { rule_type: "minimum_amount", passed: true },
    { rule_type: "required_products", passed: null },
    { rule_type: "fraud_detection", passed: false },
  ] }), ["fraud_detection"]);
});

test("No recupera motivos históricos ambiguos", () => {
  assert.deepEqual(getRejectionRuleTypesFromMetadata({ results: [
    { rule_type: "minimum_amount", passed: false },
    { rule_type: "required_products", passed: false },
  ] }), []);
});

// No inferir motivos cuando los metadatos explícitos son inválidos.
test("Descarta metadatos inválidos o insuficientes", () => {
  const invalidMetadata = [
    undefined, null, [], {}, { results: [] },
    { results: [{ rule_type: "fraud_detection", passed: true }] },
    { results: [{ rule_type: "fraud_detection", passed: "false" }] },
    { results: [{ rule_type: "unknown_rule", passed: false }] },
    { rejectionRuleTypes: ["unknown_rule"], results: [{ rule_type: "fraud_detection", passed: false }] },
    { rejectionRuleTypes: [], results: [{ rule_type: "fraud_detection", passed: false }] },
  ];
  for (const metadata of invalidMetadata) {
    const ruleTypes = getRejectionRuleTypesFromMetadata(metadata);
    assert.deepEqual(ruleTypes, []);
    assert.equal(getTicketRejectionMessage(ruleTypes), defaultMessage);
  }
});
