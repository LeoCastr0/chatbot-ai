import { test } from "node:test"
import assert from "node:assert/strict"
import { VectorRepository } from "../src/vectorRepository.ts"

function seed() {
  const repo = new VectorRepository(":memory:");
  repo.insert("ferias.txt", "ferias de 30 dias", [1, 0]);
  repo.insert("final-de-ano.txt", "pausa coletiva no natal", [0, 1]);
  return repo;
}

test("search recupera o chunk mais similar (regressao do bug 'embreddings')", () => {
  const results = seed().search("ferias", [1, 0], 5, 0.5);
  assert.equal(results.length, 1);
  assert.equal(results[0].source, "ferias.txt");
  assert.equal(results[0].chunk, "ferias de 30 dias");
});

test("search respeita minScore e topK", () => {
  const repo = seed();
  assert.equal(repo.search("bolo", [0.5, 0.5], 5, 0.99).length, 0);
  assert.equal(repo.search("bolo", [0.5, 0.5], 1, 0).length, 1);
});

test("rank retorna todos os chunks ordenados por score", () => {
  const ranked = seed().rank("natal", [0, 1]);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].source, "final-de-ano.txt");
  assert.ok(ranked[0].score > ranked[1].score);
});

test("deleteBySource permite reingestao sem duplicar", () => {
  const repo = seed();
  repo.deleteBySource("ferias.txt");
  assert.equal(repo.count(), 1);
});
