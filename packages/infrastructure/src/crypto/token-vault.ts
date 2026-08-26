import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** AES-256-GCM: 12 bytes é o tamanho de nonce recomendado para GCM. */
const IV_BYTES = 12;
const ALGORITHM = "aes-256-gcm";

export type SealedToken = {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
};

export class TokenDecryptionError extends Error {
  constructor(reason: string) {
    super(`Falha ao decifrar token: ${reason}`);
    this.name = "TokenDecryptionError";
  }
}

export type TokenVaultOptions = {
  /** Chaves por versão, em hexadecimal de 64 caracteres. */
  keys: Record<number, string>;
  /** Versão usada para cifrar a partir de agora. */
  currentVersion: number;
};

/**
 * Cofre dos tokens de marketplace.
 *
 * GCM em vez de CBC porque autentica junto com cifrar: um ciphertext adulterado
 * falha na verificação da tag em vez de decifrar em lixo silencioso.
 *
 * `keyVersion` é gravado com cada token para permitir rotação de chave sem
 * downtime — a chave nova cifra o que entra, as antigas continuam decifrando o
 * que já está gravado, e uma rotina de reencriptação drena o resto.
 *
 * O sistema nunca armazena a senha do marketplace: só estes tokens, obtidos por
 * OAuth e cifrados aqui.
 */
export class TokenVault {
  private readonly keys = new Map<number, Buffer>();
  private readonly currentVersion: number;

  constructor({ keys, currentVersion }: TokenVaultOptions) {
    for (const [version, hex] of Object.entries(keys)) {
      this.keys.set(Number(version), parseKey(hex));
    }

    if (!this.keys.has(currentVersion)) {
      throw new Error(`ENCRYPTION_KEY_VERSION=${currentVersion} não tem chave correspondente`);
    }

    this.currentVersion = currentVersion;
  }

  seal(plaintext: string): SealedToken {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.keyFor(this.currentVersion), iv);

    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);

    return {
      ciphertext: ciphertext.toString("base64"),
      iv: iv.toString("base64"),
      authTag: cipher.getAuthTag().toString("base64"),
      keyVersion: this.currentVersion,
    };
  }

  open(sealed: SealedToken): string {
    const key = this.keys.get(sealed.keyVersion);
    if (!key) throw new TokenDecryptionError(`chave versão ${sealed.keyVersion} indisponível`);

    try {
      const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(sealed.iv, "base64"));
      decipher.setAuthTag(Buffer.from(sealed.authTag, "base64"));

      return Buffer.concat([
        decipher.update(Buffer.from(sealed.ciphertext, "base64")),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      // A mensagem original do OpenSSL não acrescenta nada e vaza detalhe de
      // implementação para o log.
      throw new TokenDecryptionError("conteúdo adulterado ou chave incorreta");
    }
  }

  /** Um token cifrado com chave antiga precisa ser regravado com a atual. */
  needsRotation(sealed: SealedToken): boolean {
    return sealed.keyVersion !== this.currentVersion;
  }

  private keyFor(version: number): Buffer {
    const key = this.keys.get(version);
    if (!key) throw new Error(`Chave versão ${version} indisponível`);
    return key;
  }
}

function parseKey(hex: string): Buffer {
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    throw new Error("Chave de criptografia deve ser hexadecimal de 64 caracteres (32 bytes)");
  }
  return Buffer.from(hex, "hex");
}
