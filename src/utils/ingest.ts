import { VectorRepository } from "../vectorRepository.ts"
import { chunkText } from "./chunkText.ts"
import { embed } from "./embed.ts"

export async function ingest(source: string, text: string, repo: VectorRepository) {
  const chunks = chunkText(text);

  // Reingestao idempotente: remove chunks antigos da mesma fonte antes de inserir.
  repo.deleteBySource(source);

  for (const chunk of chunks) {
    const embeddings = await embed(chunk);
    repo.insert(source, chunk, embeddings);
  }

  console.log(`${chunks.length} chunks ingeridos de "${source}"`)
}
