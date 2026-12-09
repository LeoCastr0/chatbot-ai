import { openai, CHAT_MODEL } from "../clients/openai.ts"
import { VectorRepository } from "../vectorRepository.ts"
import { embed } from "./embed.ts"
import { buildRagPrompt } from "./buildRagPrompt.ts"
import { withRetry } from "./withRetry.ts"

export async function ragAnswer(question: string, repo: VectorRepository, chunks?: string[]) {
  // 1 e 2. embeds a pergunta e busca os chunks mais relevantes (se ainda nao foram recuperados)
  let context = chunks;
  if (!context) {
    const questionEmbeddings = await embed(question);
    context = repo.search(question, questionEmbeddings, 5).map(r => r.chunk);
  }

  // 3. monta o prompt e chama o modelo (temperature 0 para respostas reprodutiveis)
  const prompt = buildRagPrompt(question, context);
  const response = await withRetry(() => openai.chat.completions.create({
    model: CHAT_MODEL,
    temperature: 0,
    messages: [{ role: "user", content: prompt }]
  }));

  // 4. Retorna a resposta final
  return response.choices[0].message.content ?? "";
}
