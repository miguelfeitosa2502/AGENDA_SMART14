// Envia lembretes por e-mail. Chamada pelo pg_cron a cada minuto (header x-cron-token). verify_jwt=false.
// MODO TESTE (secret RESEND_TEST_TO definido): remetente FIXO onboarding@resend.dev, destinatário = RESEND_TEST_TO.
// MODO PRODUÇÃO (RESEND_TEST_TO ausente): exige MAIL_FROM de domínio verificado no Resend; envia ao e-mail de cada usuário.
import {createClient} from "https://esm.sh/@supabase/supabase-js@2.45.4";
const TEST_FROM="Agenda Smart (TESTE) <onboarding@resend.dev>";
const FREE=/@(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|proton|protonmail)\./i;
const J=(b:unknown,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{"Content-Type":"application/json"}});
const esc=(s:unknown)=>String(s??"").replace(/[&<>"']/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const sleep=(ms:number)=>new Promise((r)=>setTimeout(r,ms));
Deno.serve(async(req)=>{
 const sb=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
 const{data:autorizado}=await sb.rpc("lembretes_validar_cron",{p_token:req.headers.get("x-cron-token")||""});
 if(!autorizado)return J({error:"não autorizado"},401);
 const key=Deno.env.get("RESEND_API_KEY"),testTo=(Deno.env.get("RESEND_TEST_TO")||"").trim(),prodFrom=(Deno.env.get("MAIL_FROM")||"").trim();
 const modo=testTo?"TESTE":"PRODUCAO",from=modo==="TESTE"?TEST_FROM:prodFrom;
 // Configuração inválida NÃO consome tentativas: os lembretes simplesmente aguardam.
 if(!key)return J({modo,error:"RESEND_API_KEY não configurada nos Secrets"},500);
 if(modo==="PRODUCAO"&&(!prodFrom||FREE.test(prodFrom)||/@resend\.dev/i.test(prodFrom)))return J({modo,error:"MAIL_FROM inválido: use um endereço de domínio próprio verificado no Resend (não gmail/outlook/resend.dev)"},500);
 const{data:rems,error:re}=await sb.rpc("lembretes_reservar",{p_limite:20});
 if(re)return J({modo,error:re.message},500);
 const res:any[]=[];
 for(const r of rems||[]){
  const set=async(p:Record<string,unknown>)=>{await sb.from("lembretes").update(p).eq("id",r.id)};
  try{
   const tar=!!r.tarefa_id,tab=tar?"tarefas":"compromissos",col=tar?"prazo":"inicio",fim=tar?["concluida","cancelada"]:["concluido","cancelado"];
   const{data:src}:any=await sb.from(tab).select(`titulo,descricao,status,${col}`).eq("id",tar?r.tarefa_id:r.compromisso_id).maybeSingle();
   if(!src||fim.includes(src.status)){await set({status:"cancelado",erro:"item removido, concluído ou cancelado"});res.push({id:r.id,r:"cancelado"});continue}
   if(Date.now()-new Date(r.disparar_em).getTime()>6*3600e3){await set({status:"falhou",erro:"expirado (mais de 6h de atraso)"});res.push({id:r.id,r:"expirado"});continue}
   const{data:pf}:any=await sb.from("preferencias").select("notificacoes_email,fuso_horario").eq("user_id",r.user_id).maybeSingle();
   if(pf?.notificacoes_email===false){await set({status:"cancelado",erro:"e-mail desativado nas preferências"});res.push({id:r.id,r:"cancelado"});continue}
   let to=testTo;
   if(modo==="PRODUCAO"){const{data:u}=await sb.auth.admin.getUserById(r.user_id);to=u?.user?.email||"";if(!to){await set({status:"falhou",erro:"usuário sem e-mail"});res.push({id:r.id,r:"sem e-mail"});continue}}
   const tz=pf?.fuso_horario||"America/Fortaleza",quando=new Date(src[col]);
   const quandoTxt=quando.toLocaleString("pt-BR",{timeZone:tz,weekday:"long",day:"2-digit",month:"long",hour:"2-digit",minute:"2-digit"});
   const min=Math.round((quando.getTime()-new Date(r.disparar_em).getTime())/60000);
   const ant=min<=0?"agora":min<60?`em ${min} minutos`:min<1440?`em ${Math.round(min/60)} hora(s)`:`em ${Math.round(min/1440)} dia(s)`;
   const html=`<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;border:1px solid #e2e5d3;border-radius:14px;overflow:hidden"><div style="background:#3D568F;color:#fff;padding:16px 20px;font-size:18px"><b>Agenda Smart</b></div><div style="padding:20px;background:#FDFDF5;color:#1B2440"><p style="margin:0 0 4px;color:#586284">Lembrete (${esc(ant)})</p><h2 style="margin:0 0 12px">${esc(src.titulo)}</h2><p style="margin:0 0 12px"><b>${tar?"Prazo":"Início"}:</b> ${esc(quandoTxt)} (${esc(tz)})</p>${src.descricao?`<p>${esc(src.descricao)}</p>`:""}${modo==="TESTE"?'<p style="margin-top:16px;padding:8px 12px;background:#EAF3B2;border-radius:8px;font-size:13px">E-mail de TESTE: em produção seria enviado ao dono do item.</p>':""}</div></div>`;
   const resp=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json","Idempotency-Key":`lembrete-${r.id}`},body:JSON.stringify({from,to:[to],subject:`${modo==="TESTE"?"[TESTE] ":""}Lembrete: ${src.titulo} (${ant})`,html})});
   const j:any=await resp.json().catch(()=>({}));
   if(resp.ok){await set({status:"enviado",enviado_em:new Date().toISOString(),resend_id:j.id??null,erro:null});res.push({id:r.id,r:"enviado",resend_id:j.id})}
   else{const msg=`HTTP ${resp.status}: ${j.message||j.name||"erro"}`.slice(0,300),perm=resp.status!==429&&resp.status<500;await set({erro:msg,status:perm||r.tentativas>=3?"falhou":"pendente"});res.push({id:r.id,r:"erro",erro:msg})}
  }catch(e){const msg=String(e instanceof Error?e.message:e).slice(0,300);await set({erro:msg,status:r.tentativas>=3?"falhou":"pendente"});res.push({id:r.id,r:"erro",erro:msg})}
  await sleep(600);
 }
 console.log(JSON.stringify({modo,processados:res.length,res}));
 return J({modo,processados:res.length,res});
});
