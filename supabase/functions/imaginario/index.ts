// Imagino 3D Gestor: função no servidor (Supabase Edge Function "imaginario"). Versão 3.
// Guarda as chaves secretas longe do telemóvel e faz dois serviços para a app:
//   tipo "claude"    -> assistente Imaginário e leitura de capturas (API da Anthropic)
//   tipo "firecrawl" -> configurações de filamentos e modelos do MakerWorld (API da Firecrawl)
// Só responde a quem tem sessão iniciada na app (verificação do JWT ligada no Supabase).
// Segredos necessários (Edge Functions → Secrets): ANTHROPIC_API_KEY e FIRECRAWL_API_KEY.
import Anthropic from "npm:@anthropic-ai/sdk";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// limpa espaços, aspas "curvas" e caracteres invisíveis que às vezes vêm agarrados ao copiar a chave
const limpa = (v?: string) => (v || "").replace(/[^\x21-\x7E]/g, "").replace(/^["']+|["']+$/g, "");
const ANTHROPIC_KEY = limpa(Deno.env.get("ANTHROPIC_API_KEY"));
const FIRECRAWL_KEY = limpa(Deno.env.get("FIRECRAWL_API_KEY"));
const anthropic = new Anthropic({ apiKey: ANTHROPIC_KEY });
const EFFORT = new Set(["low", "medium", "high"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erro: "Método não suportado" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ erro: "Pedido inválido" }, 400); }

  try {
    if (body.tipo === "claude") {
      if (!ANTHROPIC_KEY) return json({ erro: "Falta a chave ANTHROPIC_API_KEY nos segredos do Supabase.", code: "tools_unavailable" }, 503);
      const tools = Array.isArray(body.tools) && body.tools.length ? body.tools : undefined;
      const msg = await anthropic.beta.messages.create({
        model: "claude-opus-5-5",
        max_tokens: 16000,
        system: typeof body.system === "string" ? body.system : undefined,
        messages: body.messages,
        tools,
        output_config: { effort: EFFORT.has(body.effort) ? body.effort : "medium" },
        // se o pedido for recusado por engano, o próprio serviço tenta outro modelo
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      } as any);
      return json(msg);
    }

    if (body.tipo === "firecrawl") {
      const key = FIRECRAWL_KEY;
      if (!key) return json({ erro: "Falta a chave FIRECRAWL_API_KEY nos segredos do Supabase.", code: "server_not_connected" }, 503);
      const { objective: _o, ...args } = body.args || {};
      const r = await fetch("https://api.firecrawl.dev/v2/scrape", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", "x-request-id": crypto.randomUUID() },
        body: JSON.stringify(args),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return json({ erro: 'Firecrawl ' + r.status + ': ' + (data.error || data.message || JSON.stringify(data).slice(0, 300)) }, r.status);
      return json(data);
    }

    return json({ erro: "Tipo de pedido desconhecido" }, 400);
  } catch (e: any) {
    const status = typeof e?.status === "number" ? e.status : 500;
    return json({ erro: "[v3] " + (e?.message || "Erro no servidor"), code: status === 429 || status === 529 ? "rate_limited" : "erro" }, status);
  }
});
