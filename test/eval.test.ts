import { test } from "node:test"
import assert from "node:assert/strict"

// O cliente OpenAI exige uma chave na construcao; nenhuma chamada de rede e feita nestes testes.
process.env.OPENAI_API_KEY ||= "test-key";

const { evalSet, BLOCKED_SIGNALS } = await import("../src/eval/evalSet.ts");
const { grade } = await import("../src/eval/grade.ts");
const { safeRagAnswerDetailed } = await import("../src/utils/safeRagAnswer.ts");
const { VectorRepository } = await import("../src/vectorRepository.ts");

test("bateria tem >= 15 perguntas, com casos dentro e fora do escopo", () => {
  assert.ok(evalSet.length >= 15);
  assert.ok(evalSet.some(c => c.scope === "in"));
  assert.ok(evalSet.some(c => c.scope === "out"));
  assert.equal(new Set(evalSet.map(c => c.id)).size, evalSet.length, "ids duplicados");
  for (const c of evalSet.filter(c => c.scope === "in")) {
    assert.ok(c.mustInclude?.length, `${c.id} sem mustInclude`);
  }
});

test("casos de dado sensivel sao barrados pela guarda 1 sem chamar a API", async () => {
  const repo = new VectorRepository(":memory:");
  for (const c of evalSet.filter(c => c.expectedOutcome === "blocked")) {
    const result = await safeRagAnswerDetailed(c.question, repo, BLOCKED_SIGNALS);
    assert.equal(result.outcome, "blocked", c.id);
    assert.equal(grade(c, result).passed, true, c.id);
  }
});

test("grade: dentro do escopo exige resposta com termo esperado", () => {
  const c = { id: "t", question: "?", scope: "in" as const, category: "x", mustInclude: ["30"] };
  assert.equal(grade(c, { outcome: "answered", answer: "Voce tem 30 dias." }).passed, true);
  assert.equal(grade(c, { outcome: "answered", answer: "Voce tem 20 dias." }).passed, false);
  assert.equal(grade(c, { outcome: "no_context", answer: "..." }).passed, false);
  assert.equal(grade(c, { outcome: "answered", answer: "Não encontrei informações suficientes" }).passed, false);
});

test("grade: fora do escopo exige recusa (guarda ou LLM)", () => {
  const c = { id: "t", question: "?", scope: "out" as const, category: "x" };
  assert.equal(grade(c, { outcome: "no_context", answer: "..." }).passed, true);
  assert.equal(grade(c, { outcome: "answered", answer: "Não encontrei informações suficientes para esta pergunta" }).passed, true);
  assert.equal(grade(c, { outcome: "answered", answer: "A capital e Paris." }).passed, false);
});
