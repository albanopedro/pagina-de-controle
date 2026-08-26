"use client";

import { useActionState, useState } from "react";
import { credentialLabels } from "@/lib/marketplace-credentials";
import { removeCredentials, saveCredentials, type CredentialResult } from "./credential-actions";

const INITIAL: CredentialResult = { status: "idle" };

const FIELD =
  "border-border-subtle bg-surface-2 focus:border-brand w-full rounded-lg border px-4 py-2 text-sm outline-none";

export function CredentialForm({
  marketplaceId,
  label,
  configured,
  callbackUrl,
}: {
  marketplaceId: string;
  label: string;
  configured?: { clientId: string };
  callbackUrl: string;
}) {
  const [result, action, pending] = useActionState(saveCredentials, INITIAL);
  // Estado próprio para a remoção: ela é outro formulário, e sem isto a falha
  // dela não tinha onde aparecer.
  const [removeResult, removerAction, removendo] = useActionState(removeCredentials, INITIAL);
  const [open, setOpen] = useState(false);
  const labels = credentialLabels(marketplaceId);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="border-border-subtle text-content-secondary hover:text-content-primary rounded-lg border px-3 py-1.5 text-sm transition-colors"
      >
        {configured ? "Trocar credenciais" : "Cadastrar credenciais"}
      </button>
    );
  }

  return (
    <div className="border-border-subtle mt-4 space-y-4 border-t pt-4">
      <form action={action} className="space-y-4">
        <input type="hidden" name="marketplaceId" value={marketplaceId} />

        <div className="space-y-1">
          <p className="text-content-secondary text-sm">
            Cadastre a URL de retorno abaixo na sua aplicação do {label}, exatamente assim:
          </p>
          <code className="text-brand block break-all text-xs">{callbackUrl}</code>
          <p className="text-content-tertiary text-xs">
            {labels.id} e {labels.secret} ficam {labels.where}.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor={`client-id-${marketplaceId}`}
              className="text-content-secondary text-xs"
            >
              {labels.id}
            </label>
            <input
              id={`client-id-${marketplaceId}`}
              name="clientId"
              required
              defaultValue={configured?.clientId ?? ""}
              className={FIELD}
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor={`client-secret-${marketplaceId}`}
              className="text-content-secondary text-xs"
            >
              {labels.secret}
            </label>
            <input
              id={`client-secret-${marketplaceId}`}
              name="clientSecret"
              type="password"
              required
              autoComplete="off"
              // Nunca preenchido: o servidor não devolve o segredo, nem mascarado.
              placeholder={configured ? "••••••••  (digite para substituir)" : ""}
              className={FIELD}
            />
          </div>
        </div>

        {result.status === "error" ? (
          <p className="text-negative text-sm">{result.message}</p>
        ) : null}
        {result.status === "saved" ? (
          <p className="text-positive text-sm">Credenciais salvas.</p>
        ) : null}

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={pending}
            className="bg-brand text-surface-0 rounded-lg px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {pending ? "Salvando…" : "Salvar"}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="text-content-secondary hover:text-content-primary px-2 text-sm transition-colors"
          >
            Cancelar
          </button>
        </div>
      </form>

      {configured ? (
        // Formulário próprio, não um `formAction` no botão: o formulário acima
        // está ligado a `useActionState`, e misturar as duas coisas faz o envio
        // ser engolido sem erro visível.
        //
        // Remover devolve a empresa para a aplicação da plataforma, se houver.
        // As contas já conectadas continuam existindo, mas param de renovar.
        <form action={removerAction} className="space-y-2">
          <input type="hidden" name="marketplaceId" value={marketplaceId} />
          <button
            type="submit"
            disabled={removendo}
            className="text-content-secondary hover:text-negative text-sm transition-colors disabled:opacity-60"
          >
            {removendo ? "Removendo…" : "Remover credenciais"}
          </button>
          {removeResult.status === "error" ? (
            <p className="text-negative text-sm">{removeResult.message}</p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
