import { describe, expect, it } from "vitest";
import { formatDocument, formatPhone, isValidCnpj, isValidCpf, isValidDocument, normalizeDocument } from "./documents";

describe("documentos", () => {
  it("CPF pelos dígitos verificadores", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("529.982.247-26")).toBe(false);
    expect(isValidCpf("111.111.111-11")).toBe(false);
  });

  it("CNPJ numérico continua valendo", () => {
    expect(isValidCnpj("11.222.333/0001-81")).toBe(true);
    expect(isValidCnpj("11.222.333/0001-82")).toBe(false);
    expect(isValidCnpj("00.000.000/0000-00")).toBe(false);
  });

  it("CNPJ alfanumérico (Receita Federal, a partir de jul/2026)", () => {
    expect(isValidCnpj("12.ABC.345/01DE-35")).toBe(true);
    expect(isValidCnpj("12abc34501de35")).toBe(true);
    expect(isValidCnpj("12.ABC.345/01DE-36")).toBe(false);
    // os dois últimos são sempre números
    expect(isValidCnpj("12.ABC.345/01DE-3A")).toBe(false);
  });

  it("normaliza: maiúsculas, sem pontuação; CPF só com números", () => {
    expect(normalizeDocument(" 12.abc.345/01de-35 ")).toBe("12ABC34501DE35");
    expect(normalizeDocument("529.982.247-25")).toBe("52998224725");
  });

  it("isValidDocument aceita CPF ou CNPJ; CPF com letra não", () => {
    expect(isValidDocument("52998224725")).toBe(true);
    expect(isValidDocument("12ABC34501DE35")).toBe(true);
    expect(isValidDocument("5299822472A")).toBe(false);
    expect(isValidDocument("123")).toBe(false);
  });

  it("formatPhone: celular e fixo com DDD", () => {
    expect(formatPhone("66999990000")).toBe("(66) 99999-0000");
    expect(formatPhone("6635310000")).toBe("(66) 3531-0000");
    expect(formatPhone("123")).toBe("123");
  });

  it("formatDocument para a tela", () => {
    expect(formatDocument("52998224725")).toBe("529.982.247-25");
    expect(formatDocument("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatDocument("12ABC34501DE35")).toBe("12.ABC.345/01DE-35");
    expect(formatDocument("x1")).toBe("x1");
  });
});
