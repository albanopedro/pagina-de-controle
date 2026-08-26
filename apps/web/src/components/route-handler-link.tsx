/**
 * Link para um Route Handler que responde com redirect para fora da aplicação.
 *
 * Existe como componente por dois motivos. O primeiro é semântico: `<Link>` do
 * Next faz navegação client-side e não segue um redirect externo, então estes
 * destinos precisam mesmo de `<a>`. O segundo é prático: silenciar a regra de
 * lint com um comentário no ponto de uso sobrevive mal à formatação automática,
 * e a intenção acabava se perdendo.
 */
export function RouteHandlerLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <a href={href} className={className ?? "text-brand underline"}>
      {children}
    </a>
  );
}
