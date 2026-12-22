// A small MCP client over Streamable HTTP for bin/image-test. The server is
// stateless: it gives no session ID, so each request stands alone.
const HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };

// A response is one JSON message or a stream of server-sent events.
function parse(type, text) {
  if (!type.includes("text/event-stream")) return [JSON.parse(text)];
  const lines = text.split("\n").filter((line) => line.startsWith("data:"));
  return lines.map((line) => JSON.parse(line.slice(5)));
}

export function mcpClient(base) {
  let lastId = 0;

  async function request(method, params = {}) {
    const id = ++lastId;
    const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    const res = await fetch(`${base}/mcp`, { method: "POST", headers: HEADERS, body });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method}: HTTP ${res.status}: ${text}`);
    const type = res.headers.get("content-type") ?? "";
    const answer = parse(type, text).find((message) => message.id === id);
    if (!answer) throw new Error(`${method}: no answer to request ${id}`);
    if (answer.error) throw new Error(`${method}: ${answer.error.message}`);
    return answer.result;
  }

  async function initialize() {
    const clientInfo = { name: "image-test", version: "1" };
    return request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo });
  }

  async function listTools() {
    const names = [];
    let cursor;
    do {
      const page = await request("tools/list", cursor ? { cursor } : {});
      for (const tool of page.tools) names.push(tool.name);
      cursor = page.nextCursor;
    } while (cursor);
    return names;
  }

  // The answer of a tool is JSON or plain text, and an error is a result too.
  async function call(name, args = {}) {
    const result = await request("tools/call", { name, arguments: args });
    const text = result.content.map((part) => part.text ?? "").join("");
    if (result.isError) return { error: text };
    try {
      return { value: JSON.parse(text) };
    } catch {
      return { value: text };
    }
  }

  return { initialize, listTools, call };
}
