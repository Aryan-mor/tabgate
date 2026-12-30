import { z } from "zod";
import { API_PORT } from "@packages/bridge/api/address";
import { CONTROL_PORT } from "@packages/control-api/address";
import { APP_PORT } from "@packages/protocol/address";

const port = (fallback: number) => z.coerce.number().int().min(1).max(65_535).default(fallback);

const environmentSchema = z.object({
  TABGATE_API_PORT: port(API_PORT),
  TABGATE_CONTROL_PORT: port(CONTROL_PORT),
  TABGATE_EXTENSION_PORT: port(APP_PORT),
});

export interface Ports {
  api: number;
  control: number;
  extension: number;
}

/** Other ports are only for tries next to a running tabgate: the extension looks for the usual one. */
export const readPorts = (env: NodeJS.ProcessEnv = process.env): Ports => {
  const read = environmentSchema.parse(env);
  return {
    api: read.TABGATE_API_PORT,
    control: read.TABGATE_CONTROL_PORT,
    extension: read.TABGATE_EXTENSION_PORT,
  };
};
