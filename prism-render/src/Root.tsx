import React from "react";
import {Composition} from "remotion";
import samplePlan from "../samples/test-plan.json";
import sampleWords from "../samples/test-words.json";
import {
  PlanComposition,
  calculatePlanMetadata,
  type PlanCompositionProps,
} from "./PlanComposition";
import {componentTypeList} from "./lib/registry";
import {VIDEO_SPEC} from "./lib/design-tokens";
import type {Plan} from "./lib/plan-schema";
import type {Word} from "./lib/words-context";

/**
 * Remotion Root
 * -------------
 * The Studio (npm run dev) and the headless renderer both start here.
 *
 *  - "PrismPlan" is the real output composition. It opens the checked-in sample
 *    plan by default so `npm run dev` shows the finished example immediately.
 *    The CLI passes the actual plan and words as input props, overriding these
 *    defaults.
 *  - Every effect also has a "preview-…" composition. Open one in the Studio
 *    sidebar to judge it alone on the sample backdrop (or on the sample footage
 *    for zoom_punch). These are registered from the component contracts, so
 *    adding a component adds its preview automatically.
 */
const defaultPlan = samplePlan as unknown as Plan;
const defaultWords = sampleWords as unknown as Word[];

const sampleMeta = defaultPlan.meta;

const defaultProps: PlanCompositionProps = {
  plan: defaultPlan,
  words: defaultWords,
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      {componentTypeList.map((contract) => (
        <Composition
          key={contract.preview.id}
          id={contract.preview.id}
          component={contract.preview.component}
          durationInFrames={contract.preview.durationInFrames}
          fps={VIDEO_SPEC.fps}
          width={VIDEO_SPEC.width}
          height={VIDEO_SPEC.height}
        />
      ))}
      <Composition
        id="PrismPlan"
        component={PlanComposition}
        durationInFrames={Math.max(
          1,
          Math.round((sampleMeta.end - sampleMeta.start) * sampleMeta.fps),
        )}
        fps={sampleMeta.fps}
        width={sampleMeta.size.width}
        height={sampleMeta.size.height}
        defaultProps={defaultProps}
        calculateMetadata={calculatePlanMetadata}
      />
    </>
  );
};
