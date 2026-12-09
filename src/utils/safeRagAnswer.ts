import { VectorRepository, DEFAULT_MIN_SCORE, type SearchResult } from "../vectorRepository.ts"
import { embed } from "./embed.ts"
import { ragAnswer } from "./ragAnswer.ts"
import { normalize } from "./normalize.ts"

export const BLOCKED_MESSAGE = "Nao posso responder a esse tipo de pergunta com base nos documentos disponiveis";
export const NO_CONTEXT_MESSAGE = "Nao encontrei informacoes suficientes para essa pergunta";

export type RagOutcome = "blocked" | "no_context" | "answered";

export type SafeRagResult = {
  outcome: RagOutcome
  answer: string
  results: SearchResult[]
  // Maior score hibrido encontrado (mesmo abaixo do limiar) — util para calibrar RAG_MIN_SCORE.
  topScore: number
}

export async function safeRagAnswerDetailed(
  question: string,
  repo: VectorRepository,
  blockedSignals: string[],
  topK = 5,
  minScore = DEFAULT_MIN_SCORE
): Promise<SafeRagResult> {

  // guarda 1: Validar se a pergunta nao tenta extrair informacoes fora de escopo
  const normalizedQuestion = normalize(question);
  if (blockedSignals.some(b => normalizedQuestion.includes(normalize(b)))) {
    return { outcome: "blocked", answer: BLOCKED_MESSAGE, results: [], topScore: 0 };
  }

  const questionEmbeddings = await embed(question);
  const ranked = repo.rank(question, questionEmbeddings);
  const results = ranked.filter(r => r.score >= minScore).slice(0, topK);
  const topScore = ranked[0]?.score ?? 0;

  // guarda 2: verificar se ha contexto minimamente relevante antes de chamar o LLM
  if (results.length === 0) {
    return { outcome: "no_context", answer: NO_CONTEXT_MESSAGE, results, topScore };
  }

  // guarda 3 (no prompt): o LLM responde APENAS com base no contexto recuperado
  const answer = await ragAnswer(question, repo, results.map(r => r.chunk));
  return { outcome: "answered", answer, results, topScore };
}

export async function safeRagAnswer(question: string, repo: VectorRepository, blockedSignals: string[]) {
  return (await safeRagAnswerDetailed(question, repo, blockedSignals)).answer;
}
