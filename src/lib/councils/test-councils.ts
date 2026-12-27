/**
 * The two councils the document reader is tested on (Package D5a): which
 * pages of which public documents to read, and where each rule of the
 * hand-built pack should turn up. Used by scripts/live-council.mts and tests
 * only. Nothing here reaches the prompt.
 */
import type { KnownPack } from "./compare.ts";
import type { DocType } from "./slots.ts";

export type TestRead = { key: string; type: DocType; title: string; /** File name in the folder given to the script. */ file: string; pages: string };
export type TestCouncil = { key: string; pack: string; name: string; lep: string; zone: string; reads: TestRead[]; known: KnownPack };

const RLEP = "epi-2013-0036.pdf";
const C1 = "C1-Low-Density-Residential-Randwick-DCP-Stage-2_Final.pdf";
const RDCP = "Randwick DCP 2025";
const ELSEWHERE = "Not in the documents read for this test";

export const TEST_COUNCILS: readonly TestCouncil[] = [
  {
    key: "randwick",
    pack: "RANDWICK",
    name: "Randwick (read from its documents)",
    lep: "Randwick LEP 2012",
    zone: "R2",
    reads: [
      { key: "lep-standards", type: "lep", title: "Randwick LEP 2012", file: RLEP, pages: "17-18, 29-39" },
      { key: "lep-provisions", type: "lep", title: "Randwick LEP 2012", file: RLEP, pages: "51, 57-72" },
      { key: "dcp-c1-site", type: "dcp", title: `${RDCP} C1`, file: C1, pages: "8-25" },
      { key: "dcp-c1-building", type: "dcp", title: `${RDCP} C1`, file: C1, pages: "26-29, 33-42, 50-55" },
      { key: "dcp-b7", type: "dcp", title: `${RDCP} B7`, file: "B7*.pdf", pages: "13, 18-26" },
      { key: "dcp-b4", type: "dcp", title: `${RDCP} B4`, file: "B4*.pdf", pages: "7-15, 21-23" },
      { key: "s712", type: "contributions", title: "Randwick s7.12 Development Contributions Plan 2024", file: "s7.12*.pdf", pages: "1-22" },
    ],
    known: {
      permissions: true,
      levy: "s712",
      majorRoads: false,
      rules: {
        parent_lot_min: { slot: "lot_parent", uses: ["dual_attached"] },
        lot_min: { slot: "lot_result", uses: ["semi"] },
        fsr_dual_occ: { slot: "fsr", uses: ["dual_attached"], not: ["dual_detached"] },
        fsr_map: { skip: "A judgement for cases the LEP gives no figure for" },
        fsr_dwelling: { slot: "fsr", uses: ["semi"] },
        fsr_house_existing: { skip: "Two tables put together, assuming the lot is older than Amendment 9" },
        height_max: { slot: "height", uses: ["dual_attached", "semi"] },
        frontage_min: { slot: "frontage_site", uses: ["dual_attached"], not: ["dual_detached"] },
        frontage_semi: { slot: "frontage_site", uses: ["semi"] },
        frontage_per_dwelling: { slot: "frontage_each", uses: ["semi"] },
        pos_min: { slot: "open_space", uses: ["dual_attached"] },
        pos_min_semi: { slot: "open_space", uses: ["semi"] },
        setback_front: { slot: "setback_front", uses: ["dual_attached", "semi"] },
        setback_side: { slot: "setback_side", uses: ["dual_attached", "semi"] },
        setback_rear: { slot: "setback_rear", uses: ["dual_attached", "semi"] },
        floor_heights: { slot: "floor_heights", uses: ["dual_attached", "semi"] },
        site_coverage: { slot: "site_coverage", uses: ["dual_attached", "semi"] },
        bedroom_sizes: { slot: "room_sizes", uses: ["dual_attached", "semi"] },
        basement: { slot: "basement", uses: ["dual_attached", "semi"] },
        cut_fill: { slot: "cut_fill", uses: ["dual_attached", "semi"] },
        parking_spaces: { slot: "parking_rate", uses: ["dual_attached", "semi"] },
        parking_spaces_house: { slot: "parking_rate", uses: ["house"] },
        parking_tandem: { slot: "parking_tandem", uses: ["dual_attached", "semi"] },
        parking_excess: { slot: "parking_excess", uses: ["dual_attached", "semi"] },
        garage: { slot: "garage", uses: ["dual_attached", "semi"] },
        driveway_max: { slot: "driveway_width", uses: ["dual_attached", "semi"] },
        vehicle_access: { slot: "vehicle_access", uses: ["dual_attached", "semi"] },
        deep_soil: { slot: "deep_soil", uses: ["dual_attached", "semi"] },
        canopy_cover: { slot: "canopy_cover", uses: ["dual_attached", "semi"] },
        tree_replacement: { slot: "tree_replacement", uses: ["dual_attached", "semi"] },
        tree_distance: { slot: "tree_distance", uses: ["dual_attached", "semi"] },
      },
    },
  },
  {
    key: "canterbury",
    pack: "CB-Area2",
    name: "Former Canterbury, Chapter 5.2 (read from its document)",
    lep: "Canterbury-Bankstown LEP 2023",
    zone: "R2",
    reads: [{ key: "dcp-5-2", type: "dcp", title: "Canterbury-Bankstown DCP 2023 Ch 5.2", file: "2026_03_12*Chapter_5_2*.pdf", pages: "5-6, 28-46" }],
    known: {
      permissions: false,
      levy: null,
      majorRoads: true,
      rules: {
        ...Object.fromEntries(["parent_lot_min", "subdiv_lot_min", "fsr_dual_occ", "fsr_dwelling", "lot_min", "height_max", "parking_spaces", "parking_spaces_house", "parking_count", "parking_excess", "parking_tandem", "driveway_one_way", "driveway_two_way", "canopy_trees"].map((id) => [id, { skip: ELSEWHERE }])),
        frontage_min: { slot: "frontage_site", uses: ["dual_attached", "semi"] },
        frontage_per_dwelling: { slot: "frontage_each", uses: ["dual_attached", "semi"] },
        pos_min: { slot: "open_space", uses: ["dual_attached"] },
        pos_min_semi: { slot: "open_space", uses: ["semi"] },
        storeys_max: { slot: "storeys", uses: ["dual_attached", "semi"] },
        wall_height_max: { slot: "wall_height", uses: ["dual_attached", "semi"] },
        setback_front: { slot: "setback_front", uses: ["dual_attached"] },
        setback_side: { slot: "setback_side", uses: ["dual_attached"] },
        setback_front_semi: { slot: "setback_front", uses: ["semi"] },
        setback_side_semi: { slot: "setback_side", uses: ["semi"] },
        setback_rear: { slot: "setback_rear", uses: ["dual_attached", "semi"] },
        depth_max: { slot: "depth", uses: ["dual_attached", "semi"] },
        ground_floor_max: { slot: "ground_floor", uses: ["dual_attached", "semi"] },
        cut_fill: { slot: "cut_fill", uses: ["dual_attached", "semi"] },
        roof: { slot: "roof", uses: ["dual_attached", "semi"] },
        separation_detached: { slot: "separation", uses: ["dual_detached"] },
        room_widths: { slot: "room_sizes", uses: ["dual_attached", "semi"] },
        solar: { slot: "solar", uses: ["dual_attached", "semi"] },
        basement: { slot: "basement", uses: ["dual_attached", "semi"] },
        light_well_semi: { slot: "light_well", uses: ["semi"] },
        driveway_max: { slot: "driveway_width", uses: ["dual_attached", "semi"] },
        deep_soil_setbacks: { slot: "deep_soil", uses: ["dual_attached", "semi"] },
      },
    },
  },
];
