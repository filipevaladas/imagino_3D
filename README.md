# Imagino 3D · Gestor de negócio

Web app (PWA) para gerir vendas, produção, produtos, filamentos, orçamentos e clientes da Imagino 3D.
Instala-se no iPhone como uma app e guarda tudo no Supabase, com cópia no dispositivo para funcionar sem rede.

- `index.html`: o gestor.
- `app/sb.js`: ligação ao Supabase (login, sincronização, fila de alterações offline, ficheiros).
- `app/extra.js`: cópia de segurança (exportar e importar) e registo do modo offline.
- `sw.js` e `manifest.webmanifest`: instalação como app e funcionamento offline.
- `supabase/configurar.sql`: prepara a base de dados (correr uma vez no SQL Editor do Supabase).

A chave que está em `app/sb.js` é a chave pública (publishable) do Supabase: foi feita para estar no browser.
Os dados estão protegidos por login; só as contas criadas em Authentication → Users conseguem ler ou alterar.
Nunca coloques aqui a chave secreta (service_role / secret).

## Assistente Imaginário e leituras da web

O assistente, a leitura de capturas e a importação de dados de filamentos e do MakerWorld passam pela função
`supabase/functions/imaginario/index.ts` (Supabase Edge Function com o nome `imaginario`).
Precisa de dois segredos em Edge Functions → Secrets: `ANTHROPIC_API_KEY` e `FIRECRAWL_API_KEY`.
As chaves ficam só no servidor; a app nunca as vê.
