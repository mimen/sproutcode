import { createContext } from "react";

import type { ForkQuestions } from "./use-fork-questions";

/** Fork: the thread's questions, for the rows of its feed. Apart from the state, which reads files. */
export const ForkQuestionsContext = createContext<ForkQuestions | null>(null);
