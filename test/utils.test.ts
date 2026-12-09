import { test } from "node:test"
import assert from "node:assert/strict"
import { chunkText } from "../src/utils/chunkText.ts"
import { cosineSimilarity } from "../src/utils/cosineSimilarity.ts"
import { keywordScore } from "../src/utils/keywordScore.ts"
import { hybridScore } from "../src/utils/hybridScore.ts"
import { normalize } from "../src/utils/normalize.ts"
import { validateInput } from "../src/utils/validateInput.ts"
import { validateOutput } from "../src/utils/validateOutput.ts"
import { buildRagPrompt } from "../src/utils/buildRagPrompt.ts"

test("chunkText divide com sobreposicao", () => {
  const text = "a".repeat(1000);
  const chunks = chunkText(text, 500, 100);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 500);
  assert.equal(chunkText("curto").length, 1);
});

test("cosineSimilarity", () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
});

test("normalize remove acentos, caixa e pontuacao", () => {
  assert.equal(normalize("Férias? Cartão de CRÉDITO!"), "ferias cartao de credito");
});

test("keywordScore ignora acentos e pontuacao", () => {
  assert.equal(keywordScore("Quantos dias de férias?", "tirar ferias de 30 dias"), 2 / 3);
  assert.equal(keywordScore("a de o", "qualquer coisa"), 0);
});

test("hybridScore pondera semantico e keyword", () => {
  assert.equal(hybridScore(1, 0), 0.7);
  assert.equal(hybridScore(0, 1, 0.5), 0.5);
});

test("validateInput bloqueia palavras sensiveis sem diferenciar caixa/acento", () => {
  assert.equal(validateInput("Qual a SENHA?", ["senha"]).isValid, false);
  assert.equal(validateInput("numero do cartão de crédito", ["cartao de credito"]).isValid, false);
  assert.equal(validateInput("", []).isValid, false);
  assert.equal(validateInput("x".repeat(11), [], 10).isValid, false);
  assert.equal(validateInput("Quantos dias de ferias?", ["senha"]).isValid, true);
});

test("validateOutput detecta sinais de alucinacao", () => {
  assert.equal(validateOutput("voce deve fazer isso", ["voce deve fazer"]).isValid, false);
  assert.equal(validateOutput("Sao 30 dias", ["voce deve fazer"]).isValid, true);
});

test("buildRagPrompt inclui contexto, pergunta e instrucao de recusa", () => {
  const prompt = buildRagPrompt("Quantos dias?", ["chunk A", "chunk B"]);
  assert.match(prompt, /chunk A/);
  assert.match(prompt, /Quantos dias\?/);
  assert.match(prompt, /nao encontrei informacoes suficientes/);
});
