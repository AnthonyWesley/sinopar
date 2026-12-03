import crypto from "node:crypto";
import type { PaymentMethod } from "../server/orders-repo";
import type { ChargeOrder, PaymentEvent, PaymentProvider } from "./types";

// ASAAS (API v3): cria o cliente e a cobrança e devolve a fatura (invoiceUrl), onde o comprador
// paga com Pix ou cartão na página segura do Asaas. O site nunca recebe dados de cartão.
// Variáveis: ASAAS_API_KEY (sem ela, modo demonstração), ASAAS_API_URL (padrão: sandbox) e
// ASAAS_WEBHOOK_TOKEN (o Asaas manda no cabeçalho `asaas-access-token`).
// Vencimento da cobrança: 3 dias.

const apiUrl = () => process.env.ASAAS_API_URL || "https://sandbox.asaas.com/api/v3";
const apiKey = () => process.env.ASAAS_API_KEY || "";

async function call<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${apiUrl()}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", access_token: apiKey(), "User-Agent": "sinopar-ferramentas" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.errors?.[0]?.description ?? `Asaas respondeu ${res.status}`);
  return data as T;
}

const dueDate = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function createCharge(order: ChargeOrder, method: PaymentMethod) {
  const customer = await call<{ id: string }>("/customers", {
    name: order.customer.name,
    cpfCnpj: order.customer.document,
    email: order.customer.email,
    mobilePhone: order.customer.phone,
    externalReference: order.id,
  });
  const payment = await call<{ id: string; invoiceUrl: string }>("/payments", {
    customer: customer.id,
    billingType: method,
    value: order.total / 100,
    dueDate: dueDate(3),
    description: `Pedido ${order.id} - Fixa Store`,
    externalReference: order.id,
  });
  return { paymentId: payment.id, invoiceUrl: payment.invoiceUrl };
}

/** Compara o cabeçalho `asaas-access-token` com ASAAS_WEBHOOK_TOKEN. Sem env configurada, sempre falso. */
export function tokenMatches(given: string | null): boolean {
  const expected = process.env.ASAAS_WEBHOOK_TOKEN;
  if (!expected || given == null) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const CONFIRM = new Set(["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"]);
const EXPIRE: Record<string, string> = {
  PAYMENT_OVERDUE: "Pagamento vencido no Asaas",
  PAYMENT_DELETED: "Cobrança removida no Asaas",
};
const REFUND = new Set(["PAYMENT_REFUNDED", "PAYMENT_CHARGEBACK_REQUESTED", "PAYMENT_CHARGEBACK_DISPUTE"]);

/** Traduz o corpo do webhook do Asaas. O pedido é `payment.externalReference` (SP-…). Inválido: null. */
export function parseAsaasEvent(body: unknown): PaymentEvent | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const b = body as { id?: unknown; event?: unknown; payment?: unknown };
  const payment = b.payment && typeof b.payment === "object" ? (b.payment as { externalReference?: unknown }) : null;
  const { id, event } = b;
  const orderId = payment?.externalReference;
  if (typeof id !== "string" || !id || typeof event !== "string" || !event || typeof orderId !== "string" || !orderId) return null;
  const base = { eventId: id, orderId, type: event };
  if (CONFIRM.has(event)) return { ...base, kind: "confirmed" };
  if (event in EXPIRE) return { ...base, kind: "expired", note: EXPIRE[event] };
  if (REFUND.has(event)) return { ...base, kind: "refunded" };
  return { ...base, kind: null };
}

export const asaasProvider: PaymentProvider = {
  id: "asaas",
  name: "Asaas",
  configured: () => Boolean(apiKey()),
  createCharge,
  async readWebhook(request) {
    if (!tokenMatches(request.headers.get("asaas-access-token"))) return { ok: false, status: 401 };
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return { ok: false, status: 400 };
    }
    const event = parseAsaasEvent(body);
    return event ? { ok: true, event } : { ok: false, status: 400 };
  },
};
