export default {
  async fetch(request, env) {
    const incoming = new URL(request.url);

    // This is a fixed-origin API gateway, not a user-controlled proxy.
    if (incoming.pathname === "/api" || incoming.pathname.startsWith("/api/")) {
      const upstream = new URL(incoming.pathname + incoming.search, "https://zero-agent.justaskaspire.workers.dev");
      const headers = new Headers(request.headers);
      headers.delete("host");
      headers.delete("cookie");

      const init = {
        method: request.method,
        headers,
        redirect: "manual"
      };
      if (request.method !== "GET" && request.method !== "HEAD") {
        init.body = request.body;
      }

      const response = await fetch(new Request(upstream, init));
      const responseHeaders = new Headers(response.headers);
      responseHeaders.set("Cache-Control", "no-store");
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders
      });
    }

    // In Pages advanced mode, static files must be served explicitly.
    return env.ASSETS.fetch(request);
  }
};
