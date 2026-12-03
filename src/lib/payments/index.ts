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

/** Cria a cobrança no provedor configurado; sem a chave dele, modo demonstração (nada é chamado). */
export async function createCharge(order: ChargeOrder, method: PaymentMethod): Promise<Charge> {
  const provider = paymentProvider();
  if (!provider.configured()) return { provider: null, paymentId: null, invoiceUrl: null, demo: true };
  const { paymentId, invoiceUrl } = await provider.createCharge(order, method);
  return { provider: provider.id, paymentId, invoiceUrl, demo: false };
}
