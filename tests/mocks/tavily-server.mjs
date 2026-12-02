// A local stand-in for Tavily's search API, for tests and local runs.
//
//   node tests/mocks/tavily-server.mjs --port 4011
//   TAVILY_BASE_URL=http://127.0.0.1:4011
//
// POST /search answers with five made-up results that mention the query.
// Directives inside the query: [[search-down]] answers 500, [[search-empty]]
// answers with no results. GET /__mock/requests lists the queries received,
// POST /__mock/reset clears them.
import { createServer } from "node:http";

export function start({ port = 4011 } = {}) {
  const queries = [];

  const server = createServer(async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };

    if (request.method === "GET" && request.url === "/__mock/requests") return send(200, { queries });
    if (request.method === "POST" && request.url === "/__mock/reset") {
      queries.length = 0;
      return send(200, {});
    }
    if (request.method !== "POST" || request.url !== "/search") return send(404, {});
    if (!/^Bearer \S+/.test(request.headers.authorization ?? "")) {
      return send(401, { detail: { error: "Unauthorized: missing or invalid API key." } });
    }

    let raw = "";
    for await (const chunk of request) raw += chunk;
    let query = "";
    try {
      query = String(JSON.parse(raw).query ?? "");
    } catch {
      return send(400, { detail: { error: "Invalid JSON." } });
    }
    queries.push(query);

    if (query.includes("[[search-down]]")) return send(500, { detail: { error: "Internal error." } });
    const results = query.includes("[[search-empty]]")
      ? []
      : [1, 2, 3, 4, 5].map((n) => ({
          title: `Mock result ${n} for: ${query.slice(0, 60)}`,
          url: `https://example${n}.test/articles/${n}`,
          content: `This is made-up web content number ${n} about "${query.slice(0, 80)}".`,
          score: 1 - n / 10,
        }));
    send(200, { query, answer: null, images: [], results, response_time: 0.01 });
  });

  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const flag = process.argv.indexOf("--port");
  const port = Number(flag > -1 ? process.argv[flag + 1] : process.env.PORT) || 4011;
  start({ port }).then(({ url }) => console.log(`Tavily stand-in is listening. Set TAVILY_BASE_URL=${url}`));
}
