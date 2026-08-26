import "server-only";
import { CurrentCompany } from "@sld/infrastructure";
import { getDb } from "@/lib/db";

export type Company = {
  id: string;
  name: string;
  /** Moeda da empresa. Toda exibição de valor passa por aqui. */
  currency: string;
  /** Fuso da empresa. Define o que é "hoje" em toda tela. */
  timezone: string;
};

let resolver: CurrentCompany | undefined;

/**
 * A empresa da instalação.
 *
 * Substitui o que era `requireActiveSession()`. Não há login, não há sessão e
 * não há escolha de empresa: o produto roda para um operador só, numa rede
 * local. As telas continuam precisando do nome, da moeda e do fuso — só que
 * agora eles vêm do banco direto, e não de uma sessão.
 *
 * Criado sob demanda pelo mesmo motivo do cliente Prisma: instanciar no topo do
 * módulo abriria conexão a cada recompilação em desenvolvimento.
 */
export async function getCompany(): Promise<Company> {
  resolver ??= new CurrentCompany(getDb());
  return resolver.resolve();
}

/** Descarta o cache — chamado quando as configurações mudam. */
export function forgetCompany(): void {
  resolver?.forget();
}
