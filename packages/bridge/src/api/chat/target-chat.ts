import { ApiError } from "../api-error";
import type { ChatTarget } from "../tabgate-headers";
import type { ConversationBook } from "./conversations";
import type { Destination } from "./find-chat";
import type { Turn } from "./turns";

/** The chat that the caller named. All given messages go there, and no history is matched. */
export const targetChat = (
  book: ConversationBook,
  target: ChatTarget,
  turns: readonly Turn[],
): Destination => {
  if (target === "new") {
    return { base: "", conversation: book.create(), turns };
  }
  const known = book.findByChat(target);
  if (known && book.isClaimed(known.id)) {
    throw new ApiError("conversation_busy", "An earlier message is still being answered.");
  }
  // What the chat says is not known, so it matches no history from now on.
  return { base: null, conversation: known ?? book.create({ chat: target, history: null }), turns };
};
