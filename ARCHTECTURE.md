# Arquitetura

Este documento descreve os componentes do projeto e como uma requisição percorre o sistema, nos dois fluxos principais: **RAG** (pergunta → recuperação → resposta) e **chatbot com memória**. Para instalação e comandos, ver o [README](README.md).

## Visão geral dos componentes

```mermaid
flowchart LR
  subgraph Entrada
    ING[src/ingest.ts]
    RAG[src/index.ts]
    CHAT[src/chatbot.ts]
    EVAL[src/eval/runEval.ts]
  end

  subgraph Núcleo
    SRA[safeRagAnswer]
    RA[ragAnswer]
    BRP[buildRagPrompt]
    CW[ContextWindow]
    MC[maybeCompress / summarizeHistory]
    SC[stitchContext]
    SR[streamResponse]
    VAL[validateInput / validateOutput]
  end

  subgraph Persistência
    VR[(VectorRepository<br/>vector_db.db)]
    MR[(MessageRepository<br/>pos_ia_m3.db)]
  end

  OAI{{OpenAI API<br/>embeddings + chat}}

  ING --> VR
  RAG --> SRA
  EVAL --> SRA
  SRA --> VR
  SRA --> RA --> BRP
  CHAT --> VAL
  CHAT --> CW
  CHAT --> MR
  CHAT --> MC --> SC --> SR
  ING -.embed.-> OAI
  SRA -.embed.-> OAI
  RA -.chat.-> OAI
  MC -.chat.-> OAI
  SR -.chat stream.-> OAI
```

| Componente | Arquivo | Responsabilidade |
|---|---|---|
| Cliente OpenAI | `src/clients/openai.ts` | Instância única do SDK. Modelos de chat e de embeddings configuráveis por variável de ambiente. |
| Chunking | `src/utils/chunkText.ts` | Divide o texto em janelas de 500 caracteres com 100 de sobreposição. |
| Embeddings | `src/utils/embed.ts` | Gera o vetor de um texto (`text-embedding-3-small`), com retry. |
| Repositório vetorial | `src/vectorRepository.ts` | Tabela `documents` (fonte, chunk, embedding em JSON). `rank` pontua todos os chunks; `search` aplica o limiar e o `topK`; `deleteBySource` garante reingestão idempotente. |
| Scoring | `src/utils/cosineSimilarity.ts`, `keywordScore.ts`, `hybridScore.ts`, `normalize.ts` | Score híbrido = `0.7 × cosseno + 0.3 × fração dos termos da pergunta presentes no chunk`, comparando os termos sem acentos, sem pontuação e sem diferença de maiúsculas. |
| Prompt RAG | `src/utils/buildRagPrompt.ts` | Instrui o modelo a responder **apenas** com o contexto e a recusar ("não encontrei informações suficientes") quando a resposta não estiver nele. Aceita exemplos few-shot. |
| RAG com guardrails | `src/utils/safeRagAnswer.ts` | Orquestra as guardas e retorna `{ outcome, answer, results, topScore }`. |
| Janela de contexto | `src/contextWindow.ts` | Histórico em memória com janela deslizante (até 2 × `maxHistoryLength` mensagens). |
| Compressão | `src/utils/maybeCompress.ts`, `summarizeHistory.ts`, `estimateTokens.ts` | Acima de cerca de 4096 tokens estimados, resume a metade mais antiga do histórico. |
| Montagem do contexto | `src/utils/stitchContext.ts` | Antepõe o resumo e o perfil do usuário como pares user/assistant antes das mensagens recentes. |
| Validação | `src/utils/validateInput.ts`, `validateOutput.ts` | Entrada: vazia, palavras bloqueadas, tamanho máximo. Saída: frases que sinalizam conselho ou alucinação. |
| Retry | `src/utils/withRetry.ts` | Backoff exponencial para erros de rate limit, de conexão, 429 e 500. |
| Memória persistente | `src/messageRepository.ts` | Tabela `messages` indexada pelo identificador da sessão (`windowId`). |
| Avaliação | `src/eval/` | Bateria de perguntas, correção determinística e runner que gera `eval-results.json`. |

## Fluxo 1 — Ingestão

```mermaid
sequenceDiagram
  participant CLI as npm run ingest
  participant I as utils/ingest
  participant OAI as OpenAI embeddings
  participant VR as VectorRepository

  CLI->>I: ingest(fonte, texto)
  I->>VR: deleteBySource(fonte)
  I->>I: chunkText(texto, 500, 100)
  loop para cada chunk
    I->>OAI: embed(chunk)
    OAI-->>I: vetor (1536 dimensões)
    I->>VR: insert(fonte, chunk, vetor)
  end
```

## Fluxo 2 — RAG: request → retrieve → response

```mermaid
flowchart TD
  Q[Pergunta do usuário] --> G1{Guarda 1<br/>contém palavra bloqueada?<br/>senha, pix, cpf...}
  G1 -- sim --> B[outcome = blocked<br/>mensagem fixa de recusa<br/>nenhuma chamada à API]
  G1 -- não --> E[embed pergunta]
  E --> R[VectorRepository.rank<br/>score híbrido de cada chunk]
  R --> F[filtra score ≥ RAG_MIN_SCORE<br/>pega top 5]
  F --> G2{Guarda 2<br/>algum chunk relevante?}
  G2 -- não --> N[outcome = no_context<br/>'Não encontrei informações suficientes'<br/>LLM não é chamado]
  G2 -- sim --> P[buildRagPrompt<br/>instrução + contexto + pergunta]
  P --> L[LLM gpt-4o-mini, temperature 0]
  L --> G3{Guarda 3 - no prompt<br/>resposta está no contexto?}
  G3 -- não --> RL[LLM recusa:<br/>'não encontrei informações suficientes']
  G3 -- sim --> A[outcome = answered<br/>resposta baseada no contexto]
```

1. **Request**: a pergunta chega por `src/index.ts`, pelo argumento da linha de comando, ou por `src/eval/runEval.ts`.
2. **Guarda 1 (entrada)**: a pergunta normalizada é comparada com a lista de sinais bloqueados. Se houver coincidência, a recusa é imediata, sem custo de API.
3. **Retrieve**: a pergunta vira embedding. Cada chunk recebe o score híbrido, e ficam os que atingem `RAG_MIN_SCORE`, até 5.
4. **Guarda 2 (relevância)**: sem nenhum chunk acima do limiar, o sistema responde que não encontrou informações e não chama o LLM. Isso evita alucinação em perguntas fora do domínio.
5. **Response**: o prompt contém apenas os chunks recuperados. O modelo raciocina sobre quais partes são relevantes e responde. Se a resposta não estiver no contexto, ele recusa (guarda 3). `temperature: 0` torna as respostas reprodutíveis para a avaliação.

O retorno estruturado (`outcome`, `answer`, `results`, `topScore`) permite que a avaliação saiba **qual** camada tratou cada pergunta.

## Fluxo 3 — Chatbot com memória

```mermaid
sequenceDiagram
  participant U as Usuário
  participant C as chatbot.ts
  participant MR as MessageRepository
  participant CW as ContextWindow
  participant OAI as OpenAI chat

  C->>MR: load(windowId)
  MR-->>C: histórico salvo
  C->>CW: restore(mensagens)
  loop até "sair"
    U->>C: pergunta
    C->>C: validateInput (vazia, bloqueadas, tamanho)
    C->>MR: save(mensagem do usuário)
    C->>CW: addUserMessage (janela deslizante)
    C->>C: maybeCompress (resume a metade antiga se passar de ~4096 tokens)
    C->>C: stitchContext
    C->>OAI: streamResponse (system prompt + histórico)
    OAI-->>U: tokens em streaming
    C->>C: validateOutput (sinais de alucinação)
    C->>MR: save(resposta do assistente) se válida
  end
  C-->>U: identificador da sessão para retomar depois
```

Pontos importantes:

- **Toda** mensagem é persistida em SQLite. A `ContextWindow` só limita o que é enviado ao modelo.
- A compressão não altera o banco: o resumo é gerado a cada turno, enquanto o histórico estiver acima do limite.
- Respostas reprovadas em `validateOutput` não são salvas, então não contaminam o histórico.

## Avaliação

```mermaid
flowchart LR
  S[evalSet.ts<br/>18 perguntas] --> P[safeRagAnswerDetailed<br/>mesmo pipeline de produção]
  P --> G[grade.ts<br/>correção determinística]
  G --> O[console PASS/FAIL<br/>+ eval-results.json]
```

Os critérios de correção e a lista de perguntas estão no [README](README.md#avaliação). O runner não usa caminhos alternativos: ele chama a mesma função de produção, então o resultado reflete o comportamento real do sistema.

## Decisões de projeto

- **SQLite nativo (`node:sqlite`)** em vez de um banco vetorial: dispensa dependências e basta para uma base de conhecimento pequena.
- **Busca híbrida**: o termo de palavra-chave ajuda quando a similaridade semântica de textos curtos em português fica próxima entre os chunks.
- **Três camadas de guarda**: a mais barata vem primeiro (comparação de texto), depois a recuperação (só embedding) e por fim o LLM. Perguntas sensíveis ou fora do domínio são barradas antes do custo maior.
- **Correção determinística** em vez de LLM-as-judge: torna a avaliação reprodutível, barata e fácil de auditar.
