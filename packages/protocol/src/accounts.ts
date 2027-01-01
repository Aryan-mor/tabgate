import { z } from "zod";
import { MAX_ACCOUNTS } from "./limits";

/** The addresses of the Google accounts that may be used, in the order to try them. */
export const accountsSchema = z
  .array(z.string().trim().toLowerCase().pipe(z.email()))
  .max(MAX_ACCOUNTS);
export type Accounts = z.infer<typeof accountsSchema>;

/** Why a job could not use its account: it did not open, or it reached its usage limit. */
export const accountIssueSchema = z.enum(["notOpen", "usedUp"]);
export type AccountIssue = z.infer<typeof accountIssueSchema>;
