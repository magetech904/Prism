import type {ComponentContract} from "./contract";
import {captionsContract} from "../components/captions";
import {doodleDrawContract} from "../components/doodle_draw";
import {hookCardContract} from "../components/hook_card";
import {stickerPopContract} from "../components/sticker_pop";
import {zoomPunchContract} from "../components/zoom_punch";

/**
 * Component registry
 * ------------------
 * The single list of effects the plan is allowed to use. The validator, the
 * plan renderer and the preview list all read from here, so adding a future
 * component means creating its file and adding one line below — no other
 * component needs to change.
 *
 * The order in this list is the order shown in error messages and the README.
 */
export const componentTypeList: ComponentContract[] = [
  captionsContract,
  zoomPunchContract,
  hookCardContract,
  doodleDrawContract,
  stickerPopContract,
];

export const registry: Record<string, ComponentContract> = Object.fromEntries(
  componentTypeList.map((contract) => [contract.type, contract]),
);

/**
 * Draw order for events that are active at the same time. The footage and
 * zoom_punch come first (layer 0), then captions, doodles, stickers and finally
 * the full-screen hook card. Within the same layer, the order in the plan wins.
 *
 * This is why a zoom_punch can never cover captions even if its event happens
 * to be written later in the events array.
 */
export const componentContractsByLayer: ComponentContract[] = [
  ...componentTypeList,
].sort((a, b) => a.layer - b.layer);
