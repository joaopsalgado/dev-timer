# Documentação do Dev Timer

Aplicação Next.js + Fumadocs mantida separadamente do build da extensão.

## Executar

```bash
npm run dev
```

Abra `http://localhost:3000`.

Para publicação, copie `.env.example` para `.env.local` e configure `NEXT_PUBLIC_SITE_URL` com a origem pública da documentação.

## Validar

```bash
npm run lint
npm run types:check
npm run build
```

O conteúdo fica em `content/docs`. As rotas `/llms.txt`, `/llms-full.txt` e `/docs/<caminho>.md` são geradas para consumo por agentes de IA.
