// Monta os volumes de um pedido para cotar nos Correios.
// Soma peso e volume de todos os itens e calcula uma caixa com esse volume. A variação sem peso e
// medidas no painel usa a CAIXA PADRÃO (decidida em 30/11/2026: 1 kg, 30×20×10 cm; a Sinopar
// valida e pode mudar). Acima de 30 kg, ou de um volume grande demais, divide em mais caixas.

export type Pack = { weightG: number; lengthCm: number; widthCm: number; heightCm: number };

export const DEFAULT_PACK: Pack = { weightG: 1000, lengthCm: 30, widthCm: 20, heightCm: 10 };

/** limites do PAC/SEDEX: 30 kg; cada lado até 100 cm; soma dos lados até 200 cm */
export const MAX_WEIGHT_G = 30_000;
const MAX_SIDE = 100;
const MAX_VOLUME = 60 * 60 * 60; // caixa folgada dentro da soma de 200 cm
const MIN = { length: 16, width: 11, height: 2 };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function buildPackages(items: { pack: Pack | null | undefined; qty: number }[]): Pack[] {
  let weight = 0;
  let volume = 0;
  let longest = 0;
  for (const { pack, qty } of items) {
    if (qty <= 0) continue;
    const p = pack ?? DEFAULT_PACK;
    weight += p.weightG * qty;
    volume += p.lengthCm * p.widthCm * p.heightCm * qty;
    longest = Math.max(longest, p.lengthCm, p.widthCm, p.heightCm);
  }
  if (weight <= 0) return [];

  const count = Math.max(1, Math.ceil(weight / MAX_WEIGHT_G), Math.ceil(volume / MAX_VOLUME));
  const each = volume / count;
  const length = clamp(Math.ceil(Math.max(longest, Math.cbrt(each))), MIN.length, MAX_SIDE);
  const width = clamp(Math.ceil(Math.sqrt(each / length)), MIN.width, MAX_SIDE);
  const height = clamp(Math.ceil(each / (length * width)), MIN.height, MAX_SIDE);
  const pack: Pack = { weightG: Math.ceil(weight / count), lengthCm: length, widthCm: width, heightCm: height };
  return Array.from({ length: count }, () => ({ ...pack }));
}
