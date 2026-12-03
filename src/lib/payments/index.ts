import "server-only";
import type { PaymentMethod } from "../server/orders-repo";
import { asaasProvider } from "./asaas";
import type { Charge, ChargeOrder, PaymentProvider } from "./types";

// Escolhe quem processa o pagamento por PAYMENT_PROVIDER (padrão: asaas). Trocar de provedor =
// implementar o contrato (types.ts), registrar aqui e mudar a variável. Ver docs/pagamentos.md.

export type { Charge, ChargeOrder, PaymentEvent, PaymentProvider } from "./types";

const PROVIDERS: Record<string, PaymentProvider> = {
  [asaasProvider.id]: asaasProvider,
};

/** O provedor configurado. Nome desconhecido é erro de configuração: nunca cai em demonstração. */
export function paymentProvider(): PaymentProvider {
  const id = (process.env.PAYMENT_PROVIDER || "asaas").trim().toLowerCase();
  const provider = PROVIDERS[id];
  if (!provider) throw new Error(`PAYMENT_PROVIDER desconhecido: "${id}". Opções: ${Object.keys(PROVIDERS).join(", ")}.`);
  return provider;
}

/** pagamento de verdade ligado; falso = modo demonstração */
export const paymentsEnabled = () => paymentProvider().configured();

/** Nome para a tela: do provedor gravado no pedido, ou do configurado. */
export function providerName(id?: string | null): string {
  if (id) return PROVIDERS[id]?.name ?? id;
  return paymentProvider().name;
}

/**
 * Cria a cobrança no provedor configurado. Sem a chave dele: modo demonstração (nada é chamado),
 * mas em produção só com PAYMENTS_DEMO=1, para a loja nunca vender sem cobrar por esquecimento.
 */
export async function createCharge(order: ChargeOrder, method: PaymentMethod): Promise<Charge> {
  const provider = paymentProvider();
  if (!provider.configured()) {
    if (process.env.NODE_ENV === "production" && process.env.PAYMENTS_DEMO !== "1") {
      throw new Error(`Pagamento não configurado: falta a chave do ${provider.name} (ASAAS_API_KEY) ou PAYMENTS_DEMO=1.`);
    }
    return { provider: null, paymentId: null, invoiceUrl: null, demo: true };
  }
  const { paymentId, invoiceUrl } = await provider.createCharge(order, method);
  return { provider: provider.id, paymentId, invoiceUrl, demo: false };
}

/** Cancela a cobrança no provedor que a criou. false = não havia o que cancelar. Falha lança. */
export async function cancelCharge(providerId: string | null, paymentId: string | null): Promise<boolean> {
  const provider = providerId ? PROVIDERS[providerId] : undefined;
  if (!provider || !paymentId) return false;
  await provider.cancelCharge(paymentId);
  return true;
}
