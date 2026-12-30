import { request } from "node:http";

export interface TestAnswer {
  body: unknown;
  headers: Record<string, string | string[] | undefined>;
  status: number;
}

export interface TestCall {
  body?: unknown;
  headers?: Record<string, string>;
  key?: string;
  method?: "DELETE" | "GET" | "OPTIONS" | "POST" | "PUT";
}

/** For tests: a request with any header, also `Host` and `Origin`, which `fetch` does not allow. */
export const testCall = (
  port: number,
  path: string,
  { body, headers, key, method = "GET" }: TestCall = {},
): Promise<TestAnswer> =>
  new Promise((resolve, reject) => {
    const text = body === undefined ? "" : JSON.stringify(body);
    const sent = {
      ...(key && { authorization: `Bearer ${key}` }),
      "content-length": String(Buffer.byteLength(text)),
      ...headers,
    };
    request({ headers: sent, host: "127.0.0.1", method, path, port }, (response) => {
      const parts: Buffer[] = [];
      response.on("data", (part: Buffer) => parts.push(part));
      response.on("end", () => {
        const answer = Buffer.concat(parts).toString("utf8");
        resolve({
          body: answer ? (JSON.parse(answer) as unknown) : undefined,
          headers: response.headers,
          status: response.statusCode ?? 0,
        });
      });
    })
      .on("error", reject)
      .end(text);
  });
