// FRETE GRÁTIS (decidido pela Sinopar em 02/12/2026):
// - Mato Grosso: PAC grátis a partir de R$ 99 em produtos;
// - resto do Brasil: PAC grátis a partir de R$ 499;
// - SEDEX sempre pago.
// Aplicado no servidor (quoteForCart) com o subtotal calculado pelos preços do banco, então a
// calculadora e o checkout dão sempre o mesmo valor.

import { onlyCepDigits, type ShippingQuote } from "./shipping";

/** centavos */
export const FREE_SHIPPING_MT = 9_900;
export const FREE_SHIPPING_BR = 49_900;
/** só o PAC fica grátis */
export const FREE_SHIPPING_SERVICE = "pac";

/** CEPs de Mato Grosso: 78000-000 a 78899-999 */
export function isMatoGrosso(cep: string): boolean {
  const n = Number(onlyCepDigits(cep));
  return n >= 78_000_000 && n <= 78_899_999;
}

/** subtotal mínimo (centavos) para o PAC grátis neste CEP */
export function freeShippingFrom(cep: string): number {
  return isMatoGrosso(cep) ? FREE_SHIPPING_MT : FREE_SHIPPING_BR;
}

/**
 * Zera o PAC quando o subtotal alcança o mínimo do CEP. Abaixo do mínimo, diz quanto falta
 * (centavos) para o cliente ver; sem PAC na cotação, não promete nada.
 */
export function applyFreeShipping(quotes: ShippingQuote[], cep: string, subtotal: number): { quotes: ShippingQuote[]; freeShippingMissing?: number } {
  if (!quotes.some((q) => q.id === FREE_SHIPPING_SERVICE)) return { quotes };
  const missing = freeShippingFrom(cep) - subtotal;
  if (missing > 0) return { quotes, freeShippingMissing: missing };
  return { quotes: quotes.map((q) => (q.id === FREE_SHIPPING_SERVICE ? { ...q, price: 0 } : q)) };
}
