import { getTenantScope } from "./tenant-context";

/**
 * Variáveis de sessão que as políticas de RLS consultam.
 *
 * `set_config(..., true)` grava **local à transação**: o valor morre no commit.
 * Com pool de conexões isso não é detalhe — um `SET` de sessão vazaria o
 * contexto de uma empresa para a requisição seguinte que reusasse a conexão.
 */
export const RLS_COMPANY_SETTING = "app.current_company";
export const RLS_BYPASS_SETTING = "app.bypass_rls";

export type RlsSetting = { name: string; value: string };

/**
 * Qual configuração a transação corrente precisa carregar.
 *
 * `undefined` quando não há escopo — e aí a política nega tudo, que é o
 * comportamento desejado: falta de contexto vira resultado vazio, não vazamento.
 */
export function rlsSettingFor(): RlsSetting | undefined {
  const scope = getTenantScope();
  if (!scope) return undefined;

  return scope.scope === "global"
    ? { name: RLS_BYPASS_SETTING, value: "on" }
    : { name: RLS_COMPANY_SETTING, value: scope.companyId };
}
