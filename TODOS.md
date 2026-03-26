# TODOS

## Migrate to vector database for artifact search

**Priority:** Medium
**Trigger:** When artifacts collection exceeds 500 items or query latency exceeds 2 seconds

**What:** Replace the current keyword-matching approach in `cloudfunctions/shared/vector-search.js` with proper vector similarity search using embeddings.

**Why:** The current `searchArtifacts()` fetches ALL artifacts from the DB and scores them in-memory with keyword overlap. This is O(n) per query. At 500+ artifacts, this will degrade to >1s response time and increase cloud function memory usage.

**How:**
1. Choose a vector DB: Milvus Lite (self-hosted) or use Dashscope's text-embedding-v3 API + cloud DB with pre-computed embeddings
2. Pre-compute embeddings for each artifact (name + dynasty + category + material + description concatenated)
3. At query time: embed the LLM-extracted features using the same model, then do cosine similarity
4. Update `scripts/import-artifacts.js` to generate embeddings during import
5. Re-tune thresholds (0.7/0.5) on a test set with the new scoring method

**Depends on:** Having >100 artifacts in the knowledge base to meaningfully test

**Created:** 2026-03-25 by /plan-eng-review
