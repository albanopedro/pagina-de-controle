import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { TokenDecryptionError, TokenVault } from "./token-vault";

const key = (seed = 1) => Buffer.alloc(32, seed).toString("hex");

const vault = (currentVersion = 1, keys: Record<number, string> = { 1: key(1) }) =>
  new TokenVault({ keys, currentVersion });

describe("TokenVault", () => {
  it("abre o que selou", () => {
    const v = vault();
    expect(v.open(v.seal("APP_USR-1234-token"))).toBe("APP_USR-1234-token");
  });

  it("nunca produz o mesmo ciphertext duas vezes", () => {
    const v = vault();
    const a = v.seal("mesmo-token");
    const b = v.seal("mesmo-token");

    // Nonce aleatório: dois tokens iguais no banco não podem se parecer, senão
    // dá para inferir quais conexões compartilham credencial.
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(a.iv).not.toBe(b.iv);
    expect(v.open(a)).toBe(v.open(b));
  });

  it("o texto claro não aparece no material selado", () => {
    const sealed = vault().seal("APP_USR-segredo");
    const material = `${sealed.ciphertext}${sealed.iv}${sealed.authTag}`;

    expect(material).not.toContain("segredo");
    expect(Buffer.from(sealed.ciphertext, "base64").toString("utf8")).not.toContain("segredo");
  });

  it("recusa ciphertext adulterado em vez de devolver lixo", () => {
    const v = vault();
    const sealed = v.seal("token");
    const adulterado = { ...sealed, ciphertext: Buffer.from("outra coisa").toString("base64") };

    // É o ganho do GCM sobre o CBC: adulteração falha, não decifra silenciosamente.
    expect(() => v.open(adulterado)).toThrow(TokenDecryptionError);
  });

  it("recusa tag de autenticação adulterada", () => {
    const v = vault();
    const sealed = v.seal("token");

    expect(() => v.open({ ...sealed, authTag: randomBytes(16).toString("base64") })).toThrow(
      TokenDecryptionError,
    );
  });

  it("recusa chave errada", () => {
    const sealed = vault().seal("token");
    const outro = vault(1, { 1: key(9) });

    expect(() => outro.open(sealed)).toThrow(TokenDecryptionError);
  });

  it("continua abrindo o que foi selado com chave antiga", () => {
    const antigo = vault(1, { 1: key(1) });
    const sealed = antigo.seal("token-antigo");

    // Rotação sem downtime: a chave nova cifra, as antigas ainda decifram.
    const rotacionado = new TokenVault({ keys: { 1: key(1), 2: key(2) }, currentVersion: 2 });

    expect(rotacionado.open(sealed)).toBe("token-antigo");
    expect(rotacionado.seal("novo").keyVersion).toBe(2);
  });

  it("aponta o que precisa ser regravado com a chave atual", () => {
    const rotacionado = new TokenVault({ keys: { 1: key(1), 2: key(2) }, currentVersion: 2 });
    const antigo = vault(1).seal("token");

    expect(rotacionado.needsRotation(antigo)).toBe(true);
    expect(rotacionado.needsRotation(rotacionado.seal("token"))).toBe(false);
  });

  it("falha claro quando a chave da versão corrente não existe", () => {
    expect(() => new TokenVault({ keys: { 1: key(1) }, currentVersion: 2 })).toThrow(
      /ENCRYPTION_KEY_VERSION=2/,
    );
  });

  it("recusa chave com tamanho errado", () => {
    expect(() => new TokenVault({ keys: { 1: "abc" }, currentVersion: 1 })).toThrow(
      /64 caracteres/,
    );
  });

  it("preserva tokens longos e com acento", () => {
    const v = vault();
    const token = `APP_USR-${"x".repeat(500)}-ção`;

    expect(v.open(v.seal(token))).toBe(token);
  });
});
