import React, {createContext, useContext} from "react";

/**
 * Event timing context
 * --------------------
 * Remotion's `<Sequence>` resets `useCurrentFrame()` to 0 when an event starts.
 * Most components want that local clock ("how long have I been on screen?").
 * Captions, hook cards and stickers also need to know their own total slot
 * length so they can finish an exit animation before the slot ends. We expose
 * both values here instead of passing extra, undocumented props to every
 * component.
 *
 * Times are in seconds on the *output* timeline (0 = first frame of the video).
 */
export type EventTiming = {
  /** When this event starts in the final video, in seconds. */
  start: number;
  /** How long this event is on screen, in seconds. */
  dur: number;
};

const EventTimingContext = createContext<EventTiming>({start: 0, dur: 3});

export const EventTimingProvider: React.FC<{
  value: EventTiming;
  children: React.ReactNode;
}> = ({value, children}) => {
  return (
    <EventTimingContext.Provider value={value}>
      {children}
    </EventTimingContext.Provider>
  );
};

export const useEventTiming = (): EventTiming => useContext(EventTimingContext);
