"use client";

import { useEffect, useState } from "react";
import { isValidCep, onlyCepDigits, type ShippingItem, type ShippingQuote } from "./shipping";

// Busca as opções de frete em /api/frete. A calculadora e o resumo do pedido pedem o mesmo
// CEP + itens ao mesmo tempo: a mesma requisição serve aos dois (cache de 5 min na página).

/** freeShippingMissing: centavos que faltam em produtos para o PAC grátis */
type Result = { quotes: ShippingQuote[]; error?: string; freeShippingMissing?: number };
export type ShippingState = Result & { loading: boolean };

const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; promise: Promise<Result> }>();
const FAILED = "Não foi possível calcular o frete agora. Tente de novo em instantes.";

function keyOf(cep: string, items: ShippingItem[]) {
  const norm = items.filter((i) => i.qty > 0).map((i) => ({ sku: i.sku, qty: i.qty })).sort((a, b) => String(a.sku).localeCompare(String(b.sku)));
  return `${cep}|${JSON.stringify(norm)}`;
}

function load(cep: string, items: ShippingItem[]): Promise<Result> {
  const key = keyOf(cep, items);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise;
  const url = `/api/frete?cep=${cep}&itens=${encodeURIComponent(key.slice(key.indexOf("|") + 1))}`;
  const promise = fetch(url)
    .then((r) => (r.ok ? (r.json() as Promise<Result>) : { quotes: [], error: FAILED }))
    .catch(() => ({ quotes: [], error: FAILED }))
    .then((res) => {
      if (res.error) cache.delete(key); // erro não fica guardado: a próxima tentativa consulta de novo
      return res;
    });
  cache.set(key, { at: Date.now(), promise });
  return promise;
}

export function useShippingQuotes(cep: string | null | undefined, items: ShippingItem[]): ShippingState {
  const valid = cep && isValidCep(cep) ? onlyCepDigits(cep) : null;
  const key = valid ? keyOf(valid, items) : "";
  const [state, setState] = useState<{ key: string; result: Result } | null>(null);

  useEffect(() => {
    if (!valid || !key) return;
    let alive = true;
    load(valid, JSON.parse(key.slice(key.indexOf("|") + 1)) as ShippingItem[]).then((result) => {
      if (alive) setState({ key, result });
    });
    return () => {
      alive = false;
    };
  }, [valid, key]);

  if (!valid) return { quotes: [], loading: false };
  if (state?.key !== key) return { quotes: [], loading: true };
  return { ...state.result, loading: false };
}
