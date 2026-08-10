# Dev Timer

Extensão privada para Chrome e Edge que cronometra o tempo dedicado a uma tarefa.

## MVP atual

- seleção de tarefas simuladas;
- iniciar, pausar, continuar, reiniciar e finalizar;
- estado persistido em `chrome.storage.local`;
- contagem correta mesmo quando o popup está fechado;
- base preparada para integração posterior com o GitLab.

## Executar

```bash
cd extension
npm install
npm run build
```

Depois, abra `chrome://extensions` ou `edge://extensions`, habilite o modo de desenvolvedor e use **Carregar sem compactação** apontando para a pasta `extension/dist`.

## Desenvolvimento

Após alterações, execute novamente `npm run build` e recarregue a extensão na página de extensões do navegador.
