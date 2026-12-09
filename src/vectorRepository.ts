import { DatabaseSync } from "node:sqlite"
import { cosineSimilarity } from "./utils/cosineSimilarity.ts"
import { hybridScore } from "./utils/hybridScore.ts"
import { keywordScore } from "./utils/keywordScore.ts"

export type SearchResult = {
  source: string
  chunk: string
  score: number
}

// Score hibrido minimo para um chunk ser considerado relevante. Calibre com `npm run eval`.
export const DEFAULT_MIN_SCORE = Number(process.env.RAG_MIN_SCORE ?? 0.4);

export class VectorRepository {
  private db: DatabaseSync

  constructor(db = "vector_db.db") {
    this.db = new DatabaseSync(db);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS documents (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source TEXT NOT NULL,
        chunk TEXT NOT NULL,
        embeddings TEXT NOT  NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }

  insert(source: string, chunk: string, embeddings: number[]) {
    this.db.prepare(
      `
      INSERT INTO documents (source, chunk, embeddings)
      VALUES (?, ?, ?)
      `
    ).run(source, chunk, JSON.stringify(embeddings));
  }

  deleteBySource(source: string) {
    this.db.prepare(`DELETE FROM documents WHERE source = ?`).run(source);
  }

  count(): number {
    const row = this.db.prepare(`SELECT COUNT(*) AS total FROM documents`).get() as { total: number };
    return row.total;
  }

  // Pontua todos os chunks (sem filtro), do mais relevante para o menos relevante.
  rank(input: string, inputEmbeddings: number[]): SearchResult[] {
    const documents = this.db.prepare(
      `
      SELECT source, chunk, embeddings FROM documents
      `
    ).all() as { source: string, chunk: string, embeddings: string }[];

    return documents.map((document) => ({
      source: document.source,
      chunk: document.chunk,
      score: hybridScore(cosineSimilarity(inputEmbeddings, JSON.parse(document.embeddings)), keywordScore(input, document.chunk))
    })).sort((d1, d2) => d2.score - d1.score)
  }

  search(input: string, inputEmbeddings: number[], topK = 5, minScore = DEFAULT_MIN_SCORE): SearchResult[] {
    return this.rank(input, inputEmbeddings).filter((d) => d.score >= minScore).slice(0, topK)
  }
}
