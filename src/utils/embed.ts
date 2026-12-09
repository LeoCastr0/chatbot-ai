import { openai, EMBEDDING_MODEL } from "../clients/openai.ts"
import { withRetry } from "./withRetry.ts"

export async function embed(input: string) {
  const response = await withRetry(() => openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input,
  }));

  return response.data[0].embedding;
}
