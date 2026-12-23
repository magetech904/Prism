import React, {createContext, useContext} from "react";

/**
 * A single word with its start and end time in seconds on the OUTPUT timeline
 * (0 = first frame of the video). This is exactly the shape Whisper produces
 * once its word list is saved as JSON: [{word, start, end}, ...].
 */
export type Word = {
  word: string;
  start: number;
  end: number;
};

const WordsContext = createContext<Word[]>([]);

export const WordsProvider: React.FC<{
  words: Word[];
  children: React.ReactNode;
}> = ({words, children}) => {
  return <WordsContext.Provider value={words}>{children}</WordsContext.Provider>;
};

export const useWords = (): Word[] => useContext(WordsContext);
