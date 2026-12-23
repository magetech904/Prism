import React, {createContext, useContext} from "react";

/**
 * Source video context
 * --------------------
 * `zoom_punch` needs to draw the same footage as the background layer so that
 * it can push the picture in without moving captions or stickers. The plan
 * renderer puts the resolved source information here; the zoom preview supplies
 * the sample clip directly.
 *
 * `startFrame` is measured in OUTPUT (composition) frames at 30 fps, which is
 * what Remotion's `trimBefore` expects: at output frame F the base video shows
 * source time `(startFrame + F) / 30` seconds. Remotion seeks the source by
 * time, so this works the same whether the source is 30, 60 or 29.97 fps — the
 * source's own frame rate is never used for trimming.
 *
 * `filter` is the optional plan-level colour treatment, applied to both the
 * base footage and the zoom copy so they match while a punch is active.
 */
export type SourceInfo = {
  /** URL produced by staticFile() for the clip inside public/. */
  src: string;
  /** First composition frame (30 fps timeline) to show for output frame 0. */
  startFrame: number;
  /** CSS filter string, or "none". */
  filter: string;
  /** Optional object-position for the crop. Currently always 50% 50%. */
  objectPosition: string;
};

const SourceContext = createContext<SourceInfo | null>(null);

export const SourceProvider: React.FC<{
  value: SourceInfo;
  children: React.ReactNode;
}> = ({value, children}) => {
  return (
    <SourceContext.Provider value={value}>{children}</SourceContext.Provider>
  );
};

export const useSource = (): SourceInfo | null => useContext(SourceContext);
