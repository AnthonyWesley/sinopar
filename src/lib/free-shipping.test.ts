import { describe, expect, it } from "vitest";
import { applyFreeShipping, freeShippingFrom, isMatoGrosso } from "./free-shipping";
import type { ShippingQuote } from "./shipping";

const quotes: ShippingQuote[] = [
  { id: "pac", label: "PAC", price: 6059, estimate: "Até 10 dias úteis" },
  { id: "sedex", label: "SEDEX", price: 7216, estimate: "Até 6 dias úteis" },
];
const price = (r: { quotes: ShippingQuote[] }, id: string) => r.quotes.find((q) => q.id === id)?.price;

describe("isMatoGrosso", () => {
  it("CEPs de 78000-000 a 78899-999", () => {
    expect(isMatoGrosso("78000-000")).toBe(true);
    expect(isMatoGrosso("78550-200")).toBe(true);
    expect(isMatoGrosso("78899999")).toBe(true);
    expect(isMatoGrosso("78900-000")).toBe(false); // RO
    expect(isMatoGrosso("79002-000")).toBe(false); // MS
    expect(isMatoGrosso("01310-100")).toBe(false);
  });
});

describe("freeShippingFrom", () => {
  it("R$ 99 em MT, R$ 499 no resto do Brasil", () => {
    expect(freeShippingFrom("78550-200")).toBe(9_900);
    expect(freeShippingFrom("01310-100")).toBe(49_900);
  });
});

describe("applyFreeShipping", () => {
  it("MT a partir de R$ 99: PAC grátis, SEDEX continua pago", () => {
    const r = applyFreeShipping(quotes, "78550-200", 9_900);
    expect(price(r, "pac")).toBe(0);
    expect(price(r, "sedex")).toBe(7216);
    expect(r.freeShippingMissing).toBeUndefined();
  });

  it("MT abaixo de R$ 99: PAC pago e diz quanto falta", () => {
    const r = applyFreeShipping(quotes, "78550-200", 9_899);
    expect(price(r, "pac")).toBe(6059);
    expect(r.freeShippingMissing).toBe(1);
  });

  it("fora de MT a partir de R$ 499: PAC grátis", () => {
    const r = applyFreeShipping(quotes, "01310-100", 49_900);
    expect(price(r, "pac")).toBe(0);
    expect(price(r, "sedex")).toBe(7216);
  });

  it("fora de MT abaixo de R$ 499: PAC pago, mesmo acima de R$ 99", () => {
    const r = applyFreeShipping(quotes, "79002-000", 20_000);
    expect(price(r, "pac")).toBe(6059);
    expect(r.freeShippingMissing).toBe(29_900);
  });

  it("sem PAC disponível, nada muda e não promete frete grátis", () => {
    const r = applyFreeShipping([quotes[1]], "01310-100", 10_000);
    expect(r.quotes).toEqual([quotes[1]]);
    expect(r.freeShippingMissing).toBeUndefined();
  });
});
