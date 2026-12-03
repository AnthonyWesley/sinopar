import { describe, expect, it } from "vitest";
import { pickQuote, ufFromCep, type ShippingQuote } from "./shipping";

const q = (id: string, price: number): ShippingQuote => ({ id, label: id.toUpperCase(), price, estimate: "" });

describe("pickQuote", () => {
  it("sem escolha, marca a opção mais barata (empate: a primeira)", () => {
    expect(pickQuote([q("pac", 1957), q("sedex", 1271)], null)?.id).toBe("sedex");
    expect(pickQuote([q("pac", 0), q("sedex", 1778)], undefined)?.id).toBe("pac");
    expect(pickQuote([q("pac", 1000), q("sedex", 1000)], "")?.id).toBe("pac");
  });
  it("respeita a escolha; escolha que sumiu cai na mais barata", () => {
    expect(pickQuote([q("pac", 1957), q("sedex", 1271)], "pac")?.id).toBe("pac");
    expect(pickQuote([q("pac", 1957), q("sedex", 1271)], "mini")?.id).toBe("sedex");
  });
  it("sem opções: null", () => {
    expect(pickQuote([], "pac")).toBeNull();
  });
});

describe("ufFromCep", () => {
  it("estado pela faixa do CEP dos Correios", () => {
    const casos: [string, string][] = [
      ["01310-100", "SP"], ["19999-999", "SP"], ["20040-020", "RJ"], ["29000-000", "ES"], ["30130-000", "MG"],
      ["40020-000", "BA"], ["49000-000", "SE"], ["50000-000", "PE"], ["57000-000", "AL"], ["58000-000", "PB"],
      ["59000-000", "RN"], ["60000-000", "CE"], ["64000-000", "PI"], ["65000-000", "MA"], ["66000-000", "PA"],
      ["68900-000", "AP"], ["69000-000", "AM"], ["69300-000", "RR"], ["69400-000", "AM"], ["69900-000", "AC"],
      ["70000-000", "DF"], ["72800-000", "GO"], ["73000-000", "DF"], ["73700-000", "GO"], ["74000-000", "GO"],
      ["76800-000", "RO"], ["77000-000", "TO"], ["78550-200", "MT"], ["78899-999", "MT"], ["79000-000", "MS"],
      ["80000-000", "PR"], ["88000-000", "SC"], ["90000-000", "RS"], ["99999-999", "RS"],
    ];
    for (const [cep, uf] of casos) expect(ufFromCep(cep), cep).toBe(uf);
  });
  it("CEP fora das faixas ou inválido: null", () => {
    expect(ufFromCep("00000-000")).toBeNull();
    expect(ufFromCep("123")).toBeNull();
  });
});
