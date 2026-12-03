import { paymentProvider, type PaymentProvider } from "@/lib/payments";
import { respondToPaymentWebhook } from "@/lib/payments/webhook-response";

// POST /api/pagamentos/webhook: avisos de pagamento do provedor configurado em PAYMENT_PROVIDER.
// A autenticação é a do provedor (Asaas: cabeçalho asaas-access-token = ASAAS_WEBHOOK_TOKEN).

export async function POST(request: Request): Promise<Response> {
  let provider: PaymentProvider;
  try {
    provider = paymentProvider();
  } catch (e) {
    console.error("[pagamento]", (e as Error).message);
    return new Response(null, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
  return respondToPaymentWebhook(provider, request);
}
