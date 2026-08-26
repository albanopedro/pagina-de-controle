# Testes de ponta a ponta

Cobrem o que teste de unidade não alcança: navegador real, socket real,
pipeline real. Vários problemas desta base só apareceram com o navegador aberto — envio
engolido por `formAction`, dado que não atravessa a fronteira de Server
Component, estático não servido deixando a página sem hidratar.

## Rodar

Os testes **não sobem os servidores**. Espere quatro coisas de pé:

```bash
brew services start postgresql@17 redis
pnpm dev            # web em :3000 e API em :3333
pnpm db:seed        # empresa da instalação e conexão do simulador
```

Depois:

```bash
pnpm test:e2e
```

## Detalhes que custaram tempo

O teste de faturamento dispara **três** vendas, não uma: o simulador cancela
cerca de 6% delas, e venda cancelada corretamente não mexe no faturamento. Com
uma só, o teste falharia em uma execução a cada dezesseis por um comportamento
que está certo.

Os seletores usam `data-testid` e não texto. Numa tela cheia de números
formatados, seletor por texto quebra a cada mudança de rótulo e produz falha que
parece bug de produto.
