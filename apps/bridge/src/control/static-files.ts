import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export interface StaticFile {
  body: Buffer;
  type: string;
}

const TYPES: ReadonlyMap<string, string> = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
]);

/** Reads the built page once, so that no path of a request ever reaches the file system. */
export const readStaticFiles = (folder: string): ReadonlyMap<string, StaticFile> => {
  const files = new Map<string, StaticFile>();
  if (!existsSync(folder)) {
    return files;
  }
  for (const name of readdirSync(folder, { encoding: "utf8", recursive: true })) {
    const file = path.join(folder, name);
    const type = TYPES.get(path.extname(name));
    if (type && statSync(file).isFile()) {
      files.set(`/${name.replaceAll("\\", "/")}`, { body: readFileSync(file), type });
    }
  }
  const index = files.get("/index.html");
  if (index) {
    files.set("/", index);
  }
  return files;
};
