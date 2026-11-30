import { describe, expect, it } from "vitest";
import { buildPackages, DEFAULT_PACK, MAX_WEIGHT_G } from "./package";

describe("buildPackages", () => {
  it("sem itens, sem volume", () => {
    expect(buildPackages([])).toEqual([]);
    expect(buildPackages([{ pack: null, qty: 0 }])).toEqual([]);
  });

  it("variação sem peso usa a caixa padrão", () => {
    const [p, ...rest] = buildPackages([{ pack: null, qty: 1 }]);
    expect(rest).toHaveLength(0);
    expect(p.weightG).toBe(DEFAULT_PACK.weightG);
    expect(p.lengthCm).toBeGreaterThanOrEqual(DEFAULT_PACK.lengthCm);
  });

  it("soma o peso e cabe o volume de todos os itens", () => {
    const pack = { weightG: 250, lengthCm: 20, widthCm: 10, heightCm: 5 };
    const [p] = buildPackages([{ pack, qty: 4 }, { pack: null, qty: 1 }]);
    expect(p.weightG).toBe(250 * 4 + DEFAULT_PACK.weightG);
    expect(p.lengthCm * p.widthCm * p.heightCm).toBeGreaterThanOrEqual(20 * 10 * 5 * 4 + 30 * 20 * 10);
  });

  it("respeita os mínimos dos Correios para peça pequena", () => {
    const [p] = buildPackages([{ pack: { weightG: 50, lengthCm: 5, widthCm: 3, heightCm: 1 }, qty: 1 }]);
    expect(p).toEqual({ weightG: 50, lengthCm: 16, widthCm: 11, heightCm: 2 });
  });

  it("acima de 30 kg divide em mais volumes, cada um dentro dos limites", () => {
    const packs = buildPackages([{ pack: { weightG: 5000, lengthCm: 30, widthCm: 20, heightCm: 15 }, qty: 13 }]);
    expect(packs).toHaveLength(3);
    for (const p of packs) {
      expect(p.weightG).toBeLessThanOrEqual(MAX_WEIGHT_G);
      expect(Math.max(p.lengthCm, p.widthCm, p.heightCm)).toBeLessThanOrEqual(100);
      expect(p.lengthCm + p.widthCm + p.heightCm).toBeLessThanOrEqual(200);
    }
    expect(packs.reduce((s, p) => s + p.weightG, 0)).toBeGreaterThanOrEqual(65_000);
  });
});
