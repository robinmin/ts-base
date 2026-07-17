/** Request handler for the Bun.serve application — exported for direct unit testing. */
export function handleRequest(request: Request): Response {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
        return new Response(
            JSON.stringify({
                status: 'ok',
                timestamp: new Date().toISOString(),
                uptime: process.uptime(),
            }),
            {
                headers: { 'Content-Type': 'application/json' },
            },
        );
    }

    return new Response(null, { status: 404 });
}
