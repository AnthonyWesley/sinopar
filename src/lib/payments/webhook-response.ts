import { revalidateTag } from "next/cache";
import { TAG_CATALOG, productTag } from "../cache-tags";
import { getDb } from "../server/db";
import { processPaymentEvent } from "../server/payment-webhook";
import type { PaymentProvider } from "./types";

// Resposta HTTP do webhook de pagamento, igual para todo provedor: autentica e traduz pelo
// provedor, aplica no banco e revalida a loja. Erro transitório do banco = 500 (o provedor reenvia).

const headers = { "Cache-Control": "no-store" };

export async function respondToPaymentWebhook(provider: PaymentProvider, request: Request): Promise<Response> {
  const read = await provider.readWebhook(request);
  if (!read.ok) return new Response(null, { status: read.status, headers });
  let result: { status: number; slugs: string[] };
  try {
    result = processPaymentEvent(getDb(), read.event, new Date(), provider.name);
  } catch (e) {
    console.log(`[pagamento] ${provider.name}: erro transitório: ${String((e as Error)?.message ?? e).slice(0, 100)}`);
    return new Response(null, { status: 500, headers });
  }
  const { status, slugs } = result;
  if (slugs.length) {
    revalidateTag(TAG_CATALOG, "max");
    for (const slug of slugs) revalidateTag(productTag(slug), "max");
  }
  return Response.json({ ok: status === 200 }, { status, headers });
}
