import React, {createContext, useContext} from "react";
import {
  DEFAULT_FONT,
  DEFAULT_PALETTE,
  type FontName,
  type Palette,
} from "./design-tokens";

/**
 * Theme context
 * -------------
 * The palette and font belong to the whole video (they live in `meta`), not to
 * an individual event. Components read them from this context. The plan
 * renderer wraps every event in a ThemeProvider, and each preview wraps itself
 * in one too, so a component never reaches for a global variable.
 */
export type PrismTheme = {
  palette: Palette;
  font: FontName;
};

const ThemeContext = createContext<PrismTheme>({
  palette: DEFAULT_PALETTE,
  font: DEFAULT_FONT,
});

export const ThemeProvider: React.FC<{
  palette: Palette;
  font: FontName;
  children: React.ReactNode;
}> = ({palette, font, children}) => {
  return (
    <ThemeContext.Provider value={{palette, font}}>
      {children}
    </ThemeContext.Provider>
  );
};

export const usePrismTheme = (): PrismTheme => useContext(ThemeContext);
