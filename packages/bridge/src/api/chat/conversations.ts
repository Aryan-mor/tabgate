import { randomUUID } from "node:crypto";
import { z } from "zod";
import { geminiChatPathSchema, type GeminiChatPath } from "@packages/protocol/chat";
import { SETUP_APP_ID } from "../apps/app-book";
import { now } from "../wire";

export const MAX_CONVERSATIONS = 1000;

/** Which Gemini chat a conversation is. No text of any message is kept. */
export const conversationSchema = z.object({
  /** The app it belongs to. Without one, it is of the setup key. */
  app: z.string().optional(),
  chat: geminiChatPathSchema.nullable(),
  /** In seconds, as the OpenAI API counts. */
  createdAt: z.number(),
  /** The key of every message in the chat. Null for a chat that was taken over. */
  history: z.string().nullable(),
  id: z.string(),
  /** Oldest first. */
  responseIds: z.array(z.string()),
});
export type Conversation = z.infer<typeof conversationSchema>;

/** Where the host keeps the conversations, newest last. */
export interface ConversationStore {
  read: () => readonly Conversation[];
  write: (conversations: readonly Conversation[]) => void;
}

export const newId = (prefix: string): string => `${prefix}${randomUUID().replaceAll("-", "")}`;

/** The conversations of one app. It can neither see nor change those of another. */
export interface ConversationBook {
  /** Keeps others from the chat while a message is on its way. Returns how to let go. */
  claim: (id: string) => () => void;
  /** Not saved until `save`. */
  create: (fields?: Partial<Conversation>) => Conversation;
  find: (id: string) => Conversation | undefined;
  /** The newest conversation of this Gemini chat. */
  findByChat: (chat: GeminiChatPath) => Conversation | undefined;
  /** The newest free chat whose messages are exactly these. */
  findByHistory: (history: string) => Conversation | undefined;
  findByResponse: (responseId: string) => Conversation | undefined;
  forget: (id: string) => void;
  isClaimed: (id: string) => boolean;
  save: (conversation: Conversation) => void;
}

/** All conversations. By itself it is the book of the setup key. */
export interface ConversationBooks extends ConversationBook {
  forApp: (appId: string) => ConversationBook;
}

export const createConversationBook = (store?: ConversationStore): ConversationBooks => {
  let conversations = [...(store?.read() ?? [])];
  const claimed = new Set<string>();

  const keep = (next: Conversation[]): void => {
    conversations = next.slice(-MAX_CONVERSATIONS);
    try {
      store?.write(conversations);
    } catch {
      // Kept until the program closes. An answer must still reach its caller.
    }
  };

  const forApp = (appId: string): ConversationBook => {
    const owner = appId === SETUP_APP_ID ? {} : { app: appId };
    const isOwn = ({ app = SETUP_APP_ID }: Conversation): boolean => app === appId;
    const own = (): Conversation[] => conversations.filter(isOwn);
    const others = (id: string): Conversation[] =>
      conversations.filter((conversation) => !isOwn(conversation) || conversation.id !== id);

    return {
      claim: (id) => {
        claimed.add(id);
        return () => {
          claimed.delete(id);
        };
      },
      create: (fields) => ({
        chat: null,
        createdAt: now(),
        history: "",
        id: newId("conv_"),
        responseIds: [],
        ...fields,
        ...owner,
      }),
      find: (id) => own().find((conversation) => conversation.id === id),
      findByChat: (chat) => own().findLast((conversation) => conversation.chat === chat),
      findByHistory: (history) =>
        own().findLast(
          (conversation) => conversation.history === history && !claimed.has(conversation.id),
        ),
      findByResponse: (responseId) =>
        own().find(({ responseIds }) => responseIds.includes(responseId)),
      forget: (id) => {
        keep(others(id));
      },
      isClaimed: (id) => claimed.has(id),
      save: (conversation) => {
        keep([...others(conversation.id), { ...conversation, ...owner }]);
      },
    };
  };

  return { ...forApp(SETUP_APP_ID), forApp };
};
