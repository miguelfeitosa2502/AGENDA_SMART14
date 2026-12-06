import webpush from "npm:web-push@3.6.7";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

type Reminder = {
  id: string;
  user_id: string;
  titulo: string;
  mensagem: string | null;
  disparar_em: string;
  compromisso_id: string | null;
  tarefa_id: string | null;
  tentativas: number;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Configuração Supabase ausente" }, 500);

  const sb = createClient(url, serviceKey, { auth: { persistSession: false } });
  const token = req.headers.get("x-cron-token") || "";
  const { data: authorized, error: authError } = await sb.rpc("lembretes_validar_cron", { p_token: token });
  if (authError || authorized !== true) return json({ error: "Não autorizado" }, 401);

  const { data: vapid, error: configError } = await sb.rpc("push_vapid_config");
  if (configError || !vapid?.public_key || !vapid?.private_key || !vapid?.subject) {
    console.error("Configuração VAPID ausente ou inacessível", configError?.message || "");
    return json({ error: "Configuração VAPID ausente no Vault" }, 500);
  }

  try {
    webpush.setVapidDetails(vapid.subject, vapid.public_key, vapid.private_key);
  } catch (error) {
    console.error("Configuração VAPID inválida", error instanceof Error ? error.message : "erro desconhecido");
    return json({ error: "Configuração VAPID inválida no Vault" }, 500);
  }

  // A RPC usa FOR UPDATE SKIP LOCKED e registra a reserva antes do envio.
  // Uma segunda execução do cron não recebe os mesmos lembretes durante a janela de retry.
  const { data: due, error: reserveError } = await sb.rpc("lembretes_reservar_push", { p_limite: 200 });
  if (reserveError) return json({ error: "Não foi possível reservar lembretes push" }, 500);

  let remindersSent = 0;
  let devicesSent = 0;
  let failed = 0;
  let expired = 0;
  let cancelled = 0;
  let withoutSubscription = 0;

  const updateReminder = async (r: Reminder, patch: Record<string, unknown>) => {
    const { data, error } = await sb
      .from("lembretes")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", r.id)
      .eq("status", "pendente")
      .eq("canal", "app")
      .select("id");
    if (error) throw new Error("Falha ao atualizar status do lembrete");
    return !!data?.length;
  };

  for (const reminder of (due || []) as Reminder[]) {
    try {
      const isTask = !!reminder.tarefa_id;
      const sourceTable = isTask ? "tarefas" : "compromissos";
      const sourceId = isTask ? reminder.tarefa_id : reminder.compromisso_id;
      const { data: source, error: sourceError } = await sb
        .from(sourceTable)
        .select("titulo,status")
        .eq("id", sourceId)
        .maybeSingle();

      if (sourceError) throw new Error("Falha ao consultar tarefa ou compromisso");
      const terminal = isTask ? ["concluida", "cancelada"] : ["concluido", "cancelado"];
      if (!source || terminal.includes(source.status)) {
        await updateReminder(reminder, {
          status: "cancelado",
          erro: "item removido, concluído ou cancelado",
        });
        cancelled++;
        continue;
      }

      const { data: prefs, error: prefsError } = await sb
        .from("preferencias")
        .select("notificacoes_app,notif_lembretes")
        .eq("user_id", reminder.user_id)
        .maybeSingle();
      if (prefsError) throw new Error("Falha ao consultar preferências de notificação");
      if (prefs?.notificacoes_app === false || prefs?.notif_lembretes === false) {
        await updateReminder(reminder, {
          status: "cancelado",
          erro: "notificações do aplicativo desativadas nas preferências",
        });
        cancelled++;
        continue;
      }

      const { data: subscriptions, error: subscriptionError } = await sb
        .from("push_subscriptions")
        .select("id,subscription")
        .eq("user_id", reminder.user_id);
      if (subscriptionError) throw new Error("Falha ao consultar inscrições push");

      // A inscrição pode ter sido removida entre a reserva e esta consulta.
      // Libera a tentativa; se o usuário inscrever um dispositivo depois, o lembrete segue elegível.
      if (!subscriptions?.length) {
        await updateReminder(reminder, {
          tentativas: Math.max(0, Number(reminder.tentativas || 0) - 1),
          erro: "sem inscrição push ativa",
        });
        withoutSubscription++;
        continue;
      }

      const payload = JSON.stringify({
        title: "Lembrete: " + (source.titulo || reminder.titulo),
        body: reminder.mensagem || "Seu compromisso está próximo.",
        url: isTask ? "./tarefas.html" : "./app.html",
        tag: "lembrete-" + reminder.id,
      });

      let delivered = 0;
      let transientFailures = 0;
      let expiredForReminder = 0;

      for (const subscription of subscriptions) {
        try {
          await webpush.sendNotification(subscription.subscription, payload);
          delivered++;
          devicesSent++;
        } catch (error) {
          const status = (error as { statusCode?: number })?.statusCode;
          if (status === 404 || status === 410) {
            const { error: deleteError } = await sb
              .from("push_subscriptions")
              .delete()
              .eq("id", subscription.id);
            if (deleteError) console.error("Não foi possível remover inscrição push expirada");
            else {
              expired++;
              expiredForReminder++;
            }
          } else {
            transientFailures++;
            console.error("Falha temporária no envio push", status || "sem status HTTP");
          }
        }
      }

      if (delivered > 0) {
        const changed = await updateReminder(reminder, {
          status: "enviado",
          enviado_em: new Date().toISOString(),
          erro: null,
        });
        if (changed) remindersSent++;
      } else if (expiredForReminder > 0 && transientFailures === 0) {
        // Todas as inscrições expiraram. Mantém o lembrete pendente para uma futura inscrição.
        await updateReminder(reminder, {
          tentativas: 0,
          erro: "inscrições push expiradas; aguardando novo dispositivo",
        });
        withoutSubscription++;
      } else {
        const message = "Falha no envio push (" + transientFailures + " dispositivo(s) com erro)";
        await updateReminder(reminder, {
          status: Number(reminder.tentativas || 0) >= 3 ? "falhou" : "pendente",
          erro: message,
        });
        failed++;
      }
    } catch (error) {
      failed++;
      const message = error instanceof Error ? error.message : "erro desconhecido";
      try {
        await updateReminder(reminder, {
          status: Number(reminder.tentativas || 0) >= 3 ? "falhou" : "pendente",
          erro: message.slice(0, 300),
        });
      } catch {
        console.error("Falha ao registrar erro do lembrete push");
      }
      console.error("Falha ao processar lembrete push", message.slice(0, 200));
    }
  }

  const result = {
    encontrados: due?.length || 0,
    lembretes_enviados: remindersSent,
    dispositivos_notificados: devicesSent,
    falhas: failed,
    sem_inscricao: withoutSubscription,
    inscricoes_expiradas_removidas: expired,
    cancelados: cancelled,
  };
  console.log(JSON.stringify(result));
  return json(result);
});
