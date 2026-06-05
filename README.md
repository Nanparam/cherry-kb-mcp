# cherry-kb-mcp

A **Model Context Protocol (MCP) server** that exposes CherryStudio Knowledge Base search capabilities as MCP tools. Built with TypeScript and the official MCP SDK.

---

## Tools

| Tool | Description |
|------|-------------|
| `list_knowledge_bases` | Lists all available knowledge bases (id, name, version, timestamps) |
| `get_knowledge_base_details` | Returns the item manifest (origin filenames + uniqueLoaderIds) of a specific KB |
| `search_knowledge` | Searches one or more KBs with semantic search; returns ranked chunks with source filenames |

---

## Prerequisites

- Node.js 18+
- CherryStudio running locally (or accessible at the configured URL)
- A valid CherryStudio bearer token

---

## Setup

### 1. Install dependencies

```bash
cd cherry-kb-mcp
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in your values:

```bash
copy .env.example .env
```

```env
CHERRY_TOKEN=your_cherry_token_here
CHERRY_API=http://localhost:23333
```

### 3. Build

```bash
npm run build
```

### 4. Run

```bash
npm start
```

Or for development (no build step):

```bash
npm run dev
```

---

## MCP Client Configuration

Add the following block to your MCP client's config (e.g., `mcp_servers.json` or Claude Desktop `claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "cherry-kb-mcp": {
      "command": "node",
      "args": ["C:\\path-to-mcp\\cherry-kb-mcp\\dist\\index.js"],
      "env": {
        "CHERRY_TOKEN": "your_cherry_token_here",
        "CHERRY_API": "http://localhost:23333"
      }
    }
  }
}
```

---

## Tool Reference

### `list_knowledge_bases`

No parameters required.

**Returns** – JSON array of knowledge base summaries:
```json
[
  {
    "id": "yOu8eV_dBzpFvzOE-xvCA",
    "name": "My KB",
    "version": "1",
    "created_at": "2024-01-01T00:00:00Z",
    "updated_at": "2024-06-01T00:00:00Z"
  }
]
```

---

### `get_knowledge_base_details`

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `kb_id` | string | ✅ | The knowledge base ID |

**Returns** – JSON array of item references:
```json
[
  {
    "id": "yOu8eV_dBzpFvzOE-xvCA",
    "name": "My KB",
    "origin_name": "document.pdf",
    "uniqueLoaderId": "abc123"
  }
]
```

---

### `search_knowledge`

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `kb_ids` | string[] | ✅ | – | Array of KB IDs to search |
| `query` | string | ✅ | – | The search query |
| `top_k` | number | ❌ | `6` | Max results to return (1–50) |
| `score_threshold` | number | ❌ | `0.5` | Min relevance score (0–1) |

**Returns** – JSON array of enriched search results:
```json
[
  {
    "pageContent": "The password policy requires...",
    "score": 0.87,
    "knowledge_base_name": "My KB",
    "source": "security-policy.pdf"
  }
]
```

---

## PowerShell Equivalence Map

| PowerShell Function | MCP Tool |
|---------------------|----------|
| `getCherryKBs` | `list_knowledge_bases` |
| `getOriginalRef $kbId` | `get_knowledge_base_details` |
| `searchKnowledge $kbIds $query $topK $scoreThreshold` | `search_knowledge` |

---

## Project Structure

```
cherry-kb-mcp/
├── src/
│   └── index.ts        # MCP server + all tool handlers
├── dist/               # Compiled JS output (after npm run build)
├── .env.example        # Environment variable template
├── .gitignore
├── package.json
├── tsconfig.json
└── README.md
```
