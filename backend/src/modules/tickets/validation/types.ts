
export type ValidationRuleType =
  | "purchase_date_range"
  | "minimum_amount"
  | "allowed_merchants"
  | "required_products"
  | "duplicate_ticket"
  | "fraud_detection";

export type ValidationFailureAction =
  | "rejected"
  | "requires_review";

export type TicketValidationStatus =
  | "approved"
  | "rejected"
  | "requires_review";

/**
 * Clasificaciones de fraude reconocidas por la plataforma
 * a partir de la información proporcionada por Veryfi.
 *
 * Los valores deben coincidir exactamente con los recibidos
 * en meta.fraud.decision.
 */
export type VeryfiFraudDecision =
  | "Not Fraud"
  | "Fraud"
  | "Requires Review";
export interface ValidationRule {
  id: string;
  rule_type: ValidationRuleType;
  configuration: Record<string, unknown>;
  failure_action: ValidationFailureAction;
  is_enabled: boolean;
}

export interface TicketProduct {
  description: string;
  quantity?: number;
  total?: number;
}

export interface TicketData {
  merchant_name?: string | null;
  purchase_date?: string | null;
  total_amount?: number | null;
  currency?: string | null;
  products?: TicketProduct[];
  file_hash?: string | null;
  duplicate_ticket_id?: string | null;
  veryfi_duplicate_status?:
    | "duplicate"
    | "not_duplicate"
    | "requires_review";

  /**
   * Clasificación de fraude obtenida de Veryfi.
   *
   * Un valor nulo representa una clasificación ausente,
   * inválida o no reconocida por la plataforma.
   */
  veryfi_fraud_decision?: VeryfiFraudDecision | null;
}

export interface RuleValidationResult {
  rule_id: string;
  rule_type: ValidationRuleType;
  passed: boolean | null;
  reason?: string;
}

export interface TicketValidationResult {
  status: TicketValidationStatus;
  results: RuleValidationResult[];
}
