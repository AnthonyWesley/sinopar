// FRETE: tipos e utilitários usados no navegador e no servidor.
// A cotação de verdade é dos Correios e roda só no servidor (src/lib/server/correios.ts, via
// /api/frete e no checkout). `mockQuotes` só vale fora de produção, quando os Correios não estão
// configurados (desenvolvimento e testes). Ver docs/integracao-frete.md.

export type ShippingQuote = {
  id: string;
  label: string;
  /** centavos */
  price: number;
  estimate: string;
};

/** item do carrinho para o frete; sem sku = caixa padrão */
export type ShippingItem = { sku?: string; qty: number };

export const onlyCepDigits = (cep: string) => cep.replace(/\D/g, "").slice(0, 8);
export const isValidCep = (cep: string) => /^\d{8}$/.test(onlyCepDigits(cep)) && !/^0{8}$/.test(onlyCepDigits(cep));
export const formatCep = (cep: string) => {
  const d = onlyCepDigits(cep);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
};

export const UFS = ["AC", "AL", "AM", "AP", "BA", "CE", "DF", "ES", "GO", "MA", "MG", "MS", "MT", "PA", "PB", "PE", "PI", "PR", "RJ", "RN", "RO", "RR", "RS", "SC", "SE", "SP", "TO"];

// faixas de distância a partir de Sinop pelos 2 primeiros dígitos do CEP (aproximação para o exemplo)
function tier(cep: string) {
  const p = Number(onlyCepDigits(cep).slice(0, 2));
  if (p === 78) return 0; // MT
  if (p >= 70 && p <= 79) return 1; // DF, GO, TO, RO, MS
  if (p <= 39 || p >= 80) return 2; // Sudeste e Sul
  return 3; // Nordeste e Norte
}

/** EXEMPLO, só fora de produção: valores fictícios por região do CEP */
export function mockQuotes(cep: string, items: { qty: number }[]): ShippingQuote[] {
  const count = items.reduce((n, i) => n + i.qty, 0);
  const t = tier(cep);
  const extra = Math.max(0, Math.ceil(count / 5) - 1) * 500; // volumes a mais
  return [
    { id: "pac", label: "PAC", price: [1890, 2690, 3490, 4290][t] + extra, estimate: `Até ${[4, 6, 8, 12][t]} dias úteis` },
    { id: "sedex", label: "SEDEX", price: [3290, 4590, 5890, 7490][t] + extra, estimate: `Até ${[2, 3, 4, 6][t]} dias úteis` },
  ];
}

// Só entrega: a loja física não entra no site (sem retirada no balcão, pedido do cliente em 09/11/2026).

/** a opção escolhida, ou a mais barata (empate: a primeira); null enquanto não há CEP */
export function pickQuote(quotes: ShippingQuote[], id: string | null | undefined): ShippingQuote | null {
  return quotes.find((q) => q.id === id) ?? quotes.reduce<ShippingQuote | null>((min, q) => (!min || q.price < min.price ? q : min), null);
}

// Faixas de CEP por estado (Correios). Usado para conferir no servidor que a UF do endereço é a
// do CEP: o frete (e o frete grátis) é calculado pelo CEP.
const CEP_UF: [number, number, string][] = [
  [1000, 19999, "SP"], [20000, 28999, "RJ"], [29000, 29999, "ES"], [30000, 39999, "MG"],
  [40000, 48999, "BA"], [49000, 49999, "SE"], [50000, 56999, "PE"], [57000, 57999, "AL"],
  [58000, 58999, "PB"], [59000, 59999, "RN"], [60000, 63999, "CE"], [64000, 64999, "PI"],
  [65000, 65999, "MA"], [66000, 68899, "PA"], [68900, 68999, "AP"], [69000, 69299, "AM"],
  [69300, 69399, "RR"], [69400, 69899, "AM"], [69900, 69999, "AC"], [70000, 72799, "DF"],
  [72800, 72999, "GO"], [73000, 73699, "DF"], [73700, 76799, "GO"], [76800, 76999, "RO"],
  [77000, 77999, "TO"], [78000, 78899, "MT"], [79000, 79999, "MS"], [80000, 87999, "PR"],
  [88000, 89999, "SC"], [90000, 99999, "RS"],
];

/** UF pelo CEP; null se o CEP é inválido ou fora das faixas */
export function ufFromCep(cep: string): string | null {
  const d = onlyCepDigits(cep);
  if (d.length !== 8) return null;
  const n = Number(d.slice(0, 5));
  return CEP_UF.find(([a, b]) => n >= a && n <= b)?.[2] ?? null;
}
