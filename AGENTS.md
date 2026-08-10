# Dev Timer — contexto para agentes

## Escopo

- `extension/`: extensão Manifest V3 em React, TypeScript e Vite.
- `docs/`: documentação Next.js e Fumadocs.
- O popup depende dos contratos genéricos `Work*`; detalhes de APIs externas ficam nos providers.

## Comandos obrigatórios

Depois de alterar a extensão:

```bash
cd extension
npm test
npm run build
```

Depois de alterar a documentação:

```bash
cd docs
npm run lint
npm run types:check
npm run build
```

## Segurança

- Nunca adicione Client Secret, access token ou refresh token ao repositório.
- Valores `VITE_*` são públicos e entram no bundle.
- OAuth deve continuar usando Authorization Code com PKCE.
- Preserve a restrição `TRUSTED_CONTEXTS` no armazenamento de tokens.
- Não habilite operações remotas quando o snapshot estiver não autenticado.

## Arquitetura

- Comandos de integração usam o prefixo `work:`.
- Novas integrações implementam `WorkProvider` e são registradas em `extension/src/services/work.ts`.
- O estado do cronômetro deve continuar persistente quando o popup ou service worker forem encerrados.
- Preserve compatibilidade com tarefas GitLab antigas que ainda tenham o campo `gitlab`.

## Fonte de verdade

Consulte `docs/content/docs` para instalação, integrações, arquitetura, segurança e troubleshooting. Não duplique explicações extensas neste arquivo.
