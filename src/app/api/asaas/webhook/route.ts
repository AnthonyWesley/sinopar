import { asaasProvider } from "@/lib/payments/asaas";
import { respondToPaymentWebhook } from "@/lib/payments/webhook-response";

// POST /api/asaas/webhook: endereço antigo, só para o Asaas, mantido para webhooks já cadastrados
// no painel do Asaas. O novo, que segue PAYMENT_PROVIDER, é /api/pagamentos/webhook.

export function POST(request: Request): Promise<Response> {
  return respondToPaymentWebhook(asaasProvider, request);
}
