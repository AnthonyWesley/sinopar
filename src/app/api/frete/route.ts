import type { NextRequest } from "next/server";
import { getDb } from "@/lib/server/db";
import { quoteForCart } from "@/lib/server/shipping-quote";
import type { ShippingItem } from "@/lib/shipping";

// GET /api/frete?cep=01310100&itens=[{"sku":"X","qty":2}]
// Cotação de frete para a calculadora (produto, carrinho, checkout). O cálculo é no servidor
// porque o código de acesso dos Correios não pode ir para o navegador. O checkout recalcula
// sozinho ao fechar o pedido, então este valor é só para mostrar.

const MAX_ITEMS = 100;

function parseItems(raw: string | null): ShippingItem[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(list)) return [];
    return list
      .slice(0, MAX_ITEMS)
      .filter((i): i is ShippingItem => Number.isInteger(i?.qty) && i.qty > 0 && i.qty <= 10_000 && (i.sku === undefined || (typeof i.sku === "string" && i.sku.length <= 80)))
      .map(({ sku, qty }) => ({ sku, qty }));
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest): Promise<Response> {
  const cep = request.nextUrl.searchParams.get("cep");
  const items = parseItems(request.nextUrl.searchParams.get("itens"));
  const result = await quoteForCart(getDb(), cep, items);
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
