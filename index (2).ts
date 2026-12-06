const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Modelos tentados em ordem quando o Google devolve 404 (modelo aposentado). GEMINI_MODEL (opcional) tem prioridade.
const MODELS = [Deno.env.get("GEMINI_MODEL"), "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
  .filter((m): m is string => !!m && /^[a-z0-9.\-]+$/.test(m));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    return jsonResponse({ error: "Server is missing GEMINI_API_KEY" }, 500);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON" }, 400);
  }

  if (
    typeof body !== "object" || body === null ||
    !("prompt" in body) || typeof body.prompt !== "string" ||
    body.prompt.trim().length === 0
  ) {
    return jsonResponse({ error: "Provide a non-empty string prompt" }, 400);
  }

  const prompt = body.prompt.trim();
  if (prompt.length > 20000) {
    return jsonResponse({ error: "Prompt must be 20,000 characters or fewer" }, 413);
  }

  try {
    const tried: string[] = [];
    for (const model of MODELS) {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        },
      );

      const result = await response.json().catch(() => ({}));
      if (response.status === 404) {
        tried.push(model + ":404");
        continue;
      }
      if (!response.ok) {
        console.error("Gemini API request failed", model, response.status, JSON.stringify(result).slice(0, 400));
        return jsonResponse({ error: "Gemini API request failed", modelo: model, status: response.status }, 502);
      }

      const text = result?.candidates?.[0]?.content?.parts
        ?.map((part: { text?: string }) => part.text ?? "")
        .join("") ?? "";

      return jsonResponse({ text, modelo: model });
    }
    console.error("Nenhum modelo disponivel", tried.join(","));
    return jsonResponse({ error: "Nenhum modelo Gemini disponivel", tentados: tried }, 502);
  } catch (error) {
    console.error("Gemini request error", error);
    return jsonResponse({ error: "Unable to reach Gemini API" }, 502);
  }
});
