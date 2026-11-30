export function makeAnalystHandler(env: (key: string) => string | undefined, fetcher?: typeof fetch): (request: Request) => Promise<Response>;
