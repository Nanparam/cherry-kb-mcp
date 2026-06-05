#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import axios, { AxiosInstance } from "axios";
import * as dotenv from "dotenv";

dotenv.config();

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const CHERRY_TOKEN = process.env.CHERRY_TOKEN ?? "";
const CHERRY_API = (process.env.CHERRY_API ?? "http://localhost:23333").replace(/\/$/, "");

if (!CHERRY_TOKEN) {
  process.stderr.write("[cherry-kb-mcp] WARNING: CHERRY_TOKEN env variable is not set.\n");
}

// ---------------------------------------------------------------------------
// Axios client
// ---------------------------------------------------------------------------
const api: AxiosInstance = axios.create({
  baseURL: CHERRY_API,
  headers: {
    Authorization: `Bearer ${CHERRY_TOKEN}`,
    Accept: "application/json; charset=UTF-8",
  },
  timeout: 30_000,
});

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A knowledge base summary returned by the list endpoint. */
interface KnowledgeBase {
  id: string;
  name: string;
  version?: string;
  created_at?: string;
  updated_at?: string;
}

/** A flat reference record built from a single KB detail. */
interface KbRef {
  id: string;
  name: string;
  origin_name: string;
  uniqueLoaderId: string;
}

/** A single search result enriched with the resolved source filename. */
interface SearchResult {
  pageContent: string;
  score: number;
  knowledge_base_name: string;
  source: string | null;
}

// ---------------------------------------------------------------------------
// Core functions  (mirrors the PowerShell logic 1-to-1)
// ---------------------------------------------------------------------------

/**
 * Equivalent of getCherryKBs():
 * Lists all knowledge bases and returns id, name, version, created_at, updated_at.
 */
async function getCherryKBs(): Promise<KnowledgeBase[]> {
  const response = await api.get<{ knowledge_bases: Record<string, unknown>[] }>(
    "/v1/knowledge-bases"
  );

  const kbs = response.data.knowledge_bases ?? [];

  // Select only the fields we care about (mirrors PS `select-object`)
  return kbs.map((kb) => ({
    id: (kb.id as string) ?? "",
    name: (kb.name as string) ?? "",
    version: (kb.version as string | undefined),
    created_at: (kb.created_at as string | undefined),
    updated_at: (kb.updated_at as string | undefined),
  }));
}

/**
 * Equivalent of getOriginalRef($kbId):
 * Fetches the detail of a single knowledge base and flattens
 * its items into { id, name, origin_name, uniqueLoaderId } records.
 */
async function getOriginalRef(kbId: string): Promise<KbRef[]> {
  const response = await api.get<{
    id: string;
    name: string;
    items: Array<{
      uniqueId: string;
      content: { origin_name?: string; [key: string]: unknown };
      [key: string]: unknown;
    }>;
  }>(`/v1/knowledge-bases/${kbId}`);

  const { id, name, items } = response.data;

  return (items ?? []).map((item) => ({
    id,
    name,
    origin_name: item.content?.origin_name ?? "",
    uniqueLoaderId: item.uniqueId ?? "",
  }));
}

/**
 * Equivalent of searchKnowledge($kbIds, $query, $topK, $scoreThreshold):
 * 1. Builds the kbdef lookup from getOriginalRef for every kbId.
 * 2. POSTs the search request.
 * 3. Enriches each result with the resolved source filename.
 */
async function searchKnowledge(
  kbIds: string[],
  query: string,
  topK: number,
  scoreThreshold: number
): Promise<SearchResult[]> {
  // Step 1 – build the flat kbdef reference list (mirrors the PS foreach loop)
  const kbdefArrays = await Promise.all(kbIds.map((id) => getOriginalRef(id)));
  const kbdef: KbRef[] = kbdefArrays.flat();

  // Step 2 – POST search
  const body = {
    query,
    knowledgeBaseIds: kbIds,
    topK,
    scoreThreshold,
  };

  const response = await api.post<{
    results: Array<{
      pageContent: string;
      score: number;
      knowledge_base_name: string;
      metadata?: { uniqueLoaderId?: string; [key: string]: unknown };
    }>;
  }>("/v1/knowledge-bases/search", body, {
    headers: { "Content-Type": "application/json; charset=UTF-8" },
  });

  const rawResults = response.data.results ?? [];

  // Step 3 – enrich with source (mirrors PS `@{n="Source";e={...}}`)
  return rawResults.map((r) => {
    const uniqueLoaderId = r.metadata?.uniqueLoaderId ?? "";
    const matchedRef = kbdef.find((ref) => ref.uniqueLoaderId === uniqueLoaderId);
    return {
      pageContent: r.pageContent,
      score: r.score,
      knowledge_base_name: r.knowledge_base_name,
      source: matchedRef?.origin_name ?? null,
    };
  });
}

// ---------------------------------------------------------------------------
// MCP Server
// ---------------------------------------------------------------------------

const server = new McpServer({
  name: "cherry-kb-mcp",
  version: "1.0.0",
});

// ── Tool 1: list_knowledge_bases ────────────────────────────────────────────
server.tool(
  "list_knowledge_bases",
  "Lists all available CherryStudio knowledge bases. Returns id, name, version, created_at, updated_at for each KB.",
  {}, // no input parameters
  async () => {
    try {
      const kbs = await getCherryKBs();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(kbs, null, 2),
          },
        ],
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: `Error listing knowledge bases: ${msg}` }],
        isError: true,
      };
    }
  }
);

// ── Tool 2: get_knowledge_base_details ──────────────────────────────────────
server.tool(
  "get_knowledge_base_details",
  "Retrieves the detailed item list of a specific knowledge base by its ID. Returns each item's origin_name and uniqueLoaderId.",
  {
    kb_id: z.string().describe("The knowledge base ID to retrieve details for."),
  },
  async ({ kb_id }) => {
    try {
      const refs = await getOriginalRef(kb_id);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(refs, null, 2),
          },
        ],
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: `Error retrieving KB details for "${kb_id}": ${msg}` }],
        isError: true,
      };
    }
  }
);

// ── Tool 3: search_knowledge ────────────────────────────────────────────────
server.tool(
  "search_knowledge",
  [
    "Searches one or more CherryStudio knowledge bases using semantic search.",
    "Returns the top matching chunks with their content, relevance score, KB name, and resolved source filename.",
  ].join(" "),
  {
    kb_ids: z
      .array(z.string())
      .min(1)
      .describe("Array of knowledge base IDs to search within."),
    query: z.string().describe("The search query / question."),
    top_k: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(6)
      .describe("Maximum number of results to return (default: 6)."),
    score_threshold: z
      .number()
      .min(0)
      .max(1)
      .default(0.5)
      .describe("Minimum relevance score threshold between 0 and 1 (default: 0.5)."),
  },
  async ({ kb_ids, query, top_k, score_threshold }) => {
    try {
      const results = await searchKnowledge(kb_ids, query, top_k, score_threshold);

      if (results.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: `No results found for query "${query}" with score ≥ ${score_threshold}.`,
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(results, null, 2),
          },
        ],
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return {
        content: [{ type: "text", text: `Error searching knowledge bases: ${msg}` }],
        isError: true,
      };
    }
  }
);

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(`[cherry-kb-mcp] Server running on stdio. API: ${CHERRY_API}\n`);
}

main().catch((err) => {
  process.stderr.write(`[cherry-kb-mcp] Fatal error: ${err}\n`);
  process.exit(1);
});
