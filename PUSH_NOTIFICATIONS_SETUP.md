# Agenda Smart — notificações push

## Estado da configuração

- A tabela `public.push_subscriptions` e a função protegida `public.push_vapid_config()` já foram criadas no Supabase `ixftuedyycrstygcinvd`.
- A Edge Function `enviar-push` está publicada no Supabase; a versão atualizada reserva lembretes de forma atômica.
- O frontend já contém o botão **Ativar avisos no dispositivo** no menu de notificações.
- A chave pública VAPID já está configurada em `js/config.js`.
- A chave privada correspondente fica exclusivamente no Supabase Vault. **Nunca crie ou publique um arquivo com a chave privada.**

## 1. Chaves VAPID no Supabase Vault

As três entradas já existem no Vault do projeto (`push_vapid_public`, `push_vapid_private` e `push_vapid_subject`). A chave pública correspondente também está em `js/config.js`. A chave privada permanece exclusivamente no Vault.

Não execute `vault.create_secret` novamente para esses nomes e não copie a chave privada para arquivos do projeto. Se um dia for necessário rotacionar o par, atualize as entradas existentes no Vault e publique a nova chave pública em `js/config.js` no mesmo ciclo.

## 2. Verificar o agendamento

O projeto já tem `pg_cron`, `pg_net` e os jobs `enviar-lembretes` e `enviar-push` ativos a cada minuto. **Não execute `cron.schedule` novamente**, pois isso pode criar um agendamento duplicado.

```sql
select jobid, jobname, schedule, active
from cron.job
where jobname in ('enviar-lembretes', 'enviar-push');
```

Depois, consulte o histórico:

```sql
select j.jobname, r.status, r.start_time, r.return_message
from cron.job_run_details r
join cron.job j on j.jobid = r.jobid
where j.jobname = 'enviar-push'
order by r.start_time desc
limit 10;
```

## 3. Publicar o frontend

Publique os arquivos deste ZIP no mesmo repositório/pasta do GitHub Pages que serve o Agenda Smart. O site precisa estar em HTTPS.

Depois de publicar:
1. Abra o Agenda Smart e entre na sua conta.
2. Clique no sino de notificações.
3. Clique em **Ativar avisos no dispositivo**.
4. Autorize as notificações no navegador.
5. Faça isso em cada computador/celular em que deseja receber avisos.

## Observações

- O navegador precisa oferecer suporte a Push API e permitir notificações.
- No iPhone/iPad, normalmente é necessário adicionar o site à Tela de Início para receber push.
- O navegador ou sistema pode limitar notificações se o aplicativo estiver em economia de bateria ou se as permissões forem bloqueadas.
- A Edge Function processa lembretes `canal = 'app'` com `status = 'pendente'` e `disparar_em` vencido.
- A notificação push é enviada pelo servidor; o site não precisa ficar aberto.
