# Agenda Smart

Aplicação web estática em português, com autenticação Supabase e páginas para painel, calendário, tarefas, projetos, finanças, hábitos, produtividade, relatórios, histórico, perfil e assistente de IA.

## Executar localmente

O projeto não exige etapa de build. Sirva a pasta raiz por HTTP (não abra os HTML diretamente por `file://`):

```bash
python3 -m http.server 8000
```

Abra `http://localhost:8000`. Para autenticação e dados reais, o navegador precisa alcançar o projeto Supabase configurado em `js/config.js`.

## Testes

Com Node.js 22 ou superior:

```bash
node --experimental-strip-types --test js/*.test.mjs supabase/functions/assistente-ia/ai.test.mjs
```

A suíte atual tem 82 testes automatizados. Ela cobre notificações, lembretes, preferências e fallback da IA. A validação de sintaxe das Edge Functions usa o runtime de TypeScript do Node; `gemini-chat` permanece uma função Deno já publicada e validada pelo Supabase.

## Edge Functions no Supabase

O diretório `supabase/functions/` contém o código-fonte recuperado das funções publicadas:

- `assistente-ia` — Gemini → Groq → Cloudflare Workers AI, com confirmação explícita antes de mutações.
- `gemini-chat` — endpoint Gemini legado, mantido ativo.
- `enviar-lembretes` — envio Resend, atualmente em modo TESTE.
- `enviar-push` — Web Push com reserva atômica, retries e limpeza de inscrições expiradas.

As funções e segredos continuam no projeto Supabase conectado. Não publique chaves de API, `service_role`, `RESEND_API_KEY`, `RESEND_TEST_TO`, nem a chave privada VAPID.

## Configuração de notificações

- Consulte `PUSH_NOTIFICATIONS_SETUP.md` para o fluxo de push e o estado da chave VAPID.
- Consulte `RESEND_SETUP.md` para os registros DNS pendentes e a mudança segura do modo TESTE para PRODUÇÃO.

## Publicação

Publique o conteúdo desta pasta no mesmo repositório e subpasta usados pelo GitHub Pages. Mantenha os caminhos relativos e publique em HTTPS. O Service Worker fica na raiz do site para cobrir a pasta do aplicativo.

## Observação sobre o histórico de migrations

O Supabase conectado registra as migrations `agenda_smart_initial_schema`, `lembretes_email`, `push_notifications_v1` e `push_atomic_reservation`. Os ZIPs recebidos não continham os arquivos SQL originais das duas primeiras migrations e o arquivo local `20261204_full_schema.sql` não corresponde, pelo nome/versão, ao registro histórico remoto. Não execute os arquivos SQL antigos em produção às cegas. A estrutura e as funções ativas foram conferidas no banco real; a migration nova `20261206180000_push_atomic_reservation.sql` corresponde à alteração aplicada nesta etapa.

## Segurança e dados

RLS permanece habilitado nas 23 tabelas públicas verificadas. O projeto não inclui dump de dados, chaves privadas ou credenciais de produção. Nenhuma tabela ou registro existente foi apagado.
