import type { Customer, PaymentMethod } from "../server/orders-repo";

// CONTRATO DE PAGAMENTO: o que a loja precisa de quem processa o pagamento (Asaas hoje; Mercado
// Pago, Stripe... amanhã). O estoque e os pedidos (server/stock.ts) só conhecem o PaymentEvent:
// pago, expirou ou estornou. Como acrescentar um provedor: docs/pagamentos.md.

/** o que a cobrança precisa do pedido; `total` em centavos */
export type ChargeOrder = { id: string; customer: Customer; total: number };

/** a cobrança gravada no pedido; no modo demonstração, provider e paymentId ficam null */
export type Charge = { provider: string | null; paymentId: string | null; invoiceUrl: string | null; demo: boolean };

/**
 * Evento do webhook já traduzido. `kind` null = evento que a loja não usa (responde 200 e ignora).
 * `eventId` é único por evento: reenvios do mesmo evento não contam duas vezes.
 * `note`: motivo na linha do tempo quando o pedido expira.
 */
export type PaymentEvent = {
  eventId: string;
  orderId: string;
  /** nome do evento no provedor, para a linha do tempo e os logs */
  type: string;
  kind: "confirmed" | "expired" | "refunded" | null;
  note?: string;
};

/** leitura do webhook: 401 = autenticação falhou; 400 = corpo inválido */
export type WebhookRead = { ok: true; event: PaymentEvent } | { ok: false; status: 400 | 401 };

export interface PaymentProvider {
  /** gravado no pedido (payment_provider) e usado em PAYMENT_PROVIDER */
  id: string;
  /** como aparece para a equipe no painel ("painel do Asaas") */
  name: string;
  /** a chave da API está configurada; sem ela, o checkout fica em modo demonstração */
  configured(): boolean;
  /** cria a cobrança e devolve o link da página de pagamento do provedor */
  createCharge(order: ChargeOrder, method: PaymentMethod): Promise<{ paymentId: string; invoiceUrl: string }>;
  /** cancela a cobrança (pedido cancelado antes de pagar), para o link de pagamento parar de valer */
  cancelCharge(paymentId: string): Promise<void>;
  /**
   * Autentica e traduz o aviso do provedor. Assíncrono porque alguns provedores (Mercado Pago)
   * mandam só o id do pagamento e o status precisa ser consultado na API deles.
   */
  readWebhook(request: Request): Promise<WebhookRead>;
}
