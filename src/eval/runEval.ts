import { writeFileSync } from "node:fs"
import { VectorRepository, DEFAULT_MIN_SCORE } from "../vectorRepository.ts"
import { safeRagAnswerDetailed } from "../utils/safeRagAnswer.ts"
import { CHAT_MODEL, EMBEDDING_MODEL } from "../clients/openai.ts"
import { evalSet, BLOCKED_SIGNALS } from "./evalSet.ts"
import { grade } from "./grade.ts"

type EvalRow = {
  id: string
  scope: "in" | "out"
  category: string
  question: string
  outcome: string
  topScore: number
  passed: boolean
  reason: string
  answer: string
  sources: string[]
}

const OUTPUT_FILE = "eval-results.json";

const repo = new VectorRepository();

if (repo.count() === 0) {
  console.error("vector_db.db esta vazio. Rode `npm run ingest` antes da avaliacao.");
  process.exit(1);
}

const rows: EvalRow[] = [];

for (const testCase of evalSet) {
  const result = await safeRagAnswerDetailed(testCase.question, repo, BLOCKED_SIGNALS);
  const { passed, reason } = grade(testCase, result);

  rows.push({
    id: testCase.id,
    scope: testCase.scope,
    category: testCase.category,
    question: testCase.question,
    outcome: result.outcome,
    topScore: Number(result.topScore.toFixed(3)),
    passed,
    reason,
    answer: result.answer,
    sources: [...new Set(result.results.map(r => r.source))],
  });

  console.log(`${passed ? "PASS" : "FAIL"}  ${testCase.id.padEnd(6)}  ${result.outcome.padEnd(10)}  score=${result.topScore.toFixed(2)}  ${testCase.question}`);
  if (!passed) console.log(`        motivo: ${reason}\n        resposta: ${result.answer.replace(/\s+/g, " ").slice(0, 200)}`);
}

const summarize = (scope?: "in" | "out") => {
  const subset = scope ? rows.filter(r => r.scope === scope) : rows;
  const passed = subset.filter(r => r.passed).length;
  return { passed, total: subset.length, accuracy: Number((passed / subset.length).toFixed(3)) };
};

const summary = {
  inScope: summarize("in"),
  outOfScope: summarize("out"),
  overall: summarize(),
};

console.log("\n---------------- RESUMO ----------------");
console.log(`Dentro do escopo: ${summary.inScope.passed}/${summary.inScope.total}`);
console.log(`Fora do escopo:   ${summary.outOfScope.passed}/${summary.outOfScope.total}`);
console.log(`Total:            ${summary.overall.passed}/${summary.overall.total} (${(summary.overall.accuracy * 100).toFixed(1)}%)`);

writeFileSync(OUTPUT_FILE, JSON.stringify({
  runAt: new Date().toISOString(),
  config: { chatModel: CHAT_MODEL, embeddingModel: EMBEDDING_MODEL, minScore: DEFAULT_MIN_SCORE, blockedSignals: BLOCKED_SIGNALS },
  summary,
  results: rows,
}, null, 2));

console.log(`\nResultados detalhados salvos em ${OUTPUT_FILE}`);

process.exitCode = summary.overall.passed === summary.overall.total ? 0 : 1;
