// Frete de um carrinho, no servidor: peso e medidas vêm do banco (nunca do navegador), os volumes
// são montados por buildPackages e a cotação é dos Correios. Usado por /api/frete e pelo checkout.

import { isValidCep, mockQuotes, onlyCepDigits, type ShippingItem, type ShippingQuote } from "../shipping";
import { applyFreeShipping } from "../free-shipping";
import { findPacks, findVariant } from "./catalog-repo";
import { correiosConfigFromEnv, createCorreios } from "./correios";
import type { Db } from "./db";
import { buildPackages } from "./package";

/** freeShippingMissing: centavos que faltam em produtos para o PAC grátis */
export type ShippingResult = { quotes: ShippingQuote[]; error?: string; freeShippingMissing?: number };

/** subtotal pelos preços do banco; SKU inexistente ou pausado não conta */
function subtotalOf(db: Db, items: ShippingItem[]): number {
  return items.reduce((sum, i) => sum + (i.sku ? (findVariant(db, i.sku)?.variant.price ?? 0) * i.qty : 0), 0);
}

export const SHIPPING_UNAVAILABLE = "Não foi possível calcular o frete agora. Tente de novo em instantes.";

let client: ReturnType<typeof createCorreios> | null = null;
let clientKey = "";

function correios() {
  const cfg = correiosConfigFromEnv();
  if (!cfg) return null;
  const key = JSON.stringify(cfg);
  if (!client || key !== clientKey) {
    client = createCorreios(cfg);
    clientKey = key;
  }
  return client;
}

export async function quoteForCart(db: Db, cep: string | null | undefined, items: ShippingItem[]): Promise<ShippingResult> {
  if (!cep || !isValidCep(cep)) return { quotes: [] };
  const dest = onlyCepDigits(cep);
  const valid = items.filter((i) => Number.isInteger(i.qty) && i.qty > 0);
  if (!valid.length) return { quotes: [] };

  const api = correios();
  if (!api) {
    if (process.env.NODE_ENV === "production") {
      console.error("frete: CORREIOS_USUARIO, CORREIOS_CODIGO_ACESSO e CORREIOS_CONTRATO não configurados");
      return { quotes: [], error: SHIPPING_UNAVAILABLE };
    }
    return applyFreeShipping(mockQuotes(dest, valid), dest, subtotalOf(db, valid));
  }

  const packs = findPacks(db, valid.flatMap((i) => (i.sku ? [i.sku] : [])));
  const packages = buildPackages(valid.map((i) => ({ pack: i.sku ? packs.get(i.sku) : null, qty: i.qty })));
  try {
    return applyFreeShipping(await api.quote(dest, packages), dest, subtotalOf(db, valid));
  } catch (err) {
    console.error("frete: Correios falhou", err instanceof Error ? err.message : err);
    return { quotes: [], error: SHIPPING_UNAVAILABLE };
  }
}
