# Agenda Smart — configuração de envio no Resend

## Estado verificado em 06/12/2026

- Domínio: `agendasmart.api.br`
- Envio habilitado; recebimento desabilitado.
- Verificação do domínio: `not_started`.
- O segredo `RESEND_TEST_TO` está ativo no Supabase; por isso `enviar-lembretes` opera em modo `TESTE` e redireciona os lembretes para o destinatário de teste.
- O job `enviar-lembretes` está ativo a cada minuto.

## Registros DNS fornecidos pelo Resend

Adicione os registros abaixo no provedor DNS que administra `agendasmart.api.br`. Se o painel completar o domínio automaticamente, informe somente o campo **Nome** exatamente como aparece aqui, sem repetir o sufixo do domínio.

| Tipo | Nome | Valor | TTL |
|---|---|---|---|
| TXT | `resend._domainkey` | `p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCf0TA6rbyL+aH48NRuJJ2txhqfaTl86g/Tc1ESLS7FqoLoszlYUYUZ8HAtlQadfY1Yj/s3Fg3W+jnb0PeZdJRcILrpKFl681IFuov2qD5kLJ4ueNqOsQme6MkvbKc/5Im8L4vkLMpAcOOchlFWcnorgkrImp+TaAYuZtGja3z8iwIDAQAB` | Auto |
| CNAME | `rsend` | `rsend-sae1.forge.rmta.net` | Auto |
| CNAME | `send` | `send.forge.rmta.net` | Auto |

Depois de publicar os registros, aguarde a propagação e solicite/verifique novamente o domínio no Resend até o status ficar verificado.

## Ativar envio real para cada usuário

1. Confirme no Resend que `agendasmart.api.br` está verificado.
2. Configure o segredo `MAIL_FROM` no Supabase com um remetente desse domínio, por exemplo `Agenda Smart <nao-responda@agendasmart.api.br>`.
3. Faça um teste de entrega controlado.
4. Só então remova o segredo `RESEND_TEST_TO` do Supabase. A ausência desse segredo muda `enviar-lembretes` para modo `PRODUCAO`, enviando ao endereço de cada usuário.

Não remova `RESEND_TEST_TO` antes de verificar o domínio e validar `MAIL_FROM`: a função foi projetada para permanecer em teste enquanto essa configuração não estiver pronta.

A chave `RESEND_API_KEY` permanece somente nos Secrets do Supabase. Nunca coloque a chave em HTML, JavaScript do navegador ou no ZIP público.
