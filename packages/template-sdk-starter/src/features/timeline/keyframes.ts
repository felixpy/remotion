import {
  getEditorKeyframeEasingChange,
  getEditorKeyframeEasingSegments,
  getEditorKeyframes,
  getEditorPropStatuses,
  getEditorSelectionItemKey,
  type EditorKeyframe,
  type EditorKeyframeChange,
  type EditorKeyframeEasing,
  type EditorKeyframeEasingSegment,
  type EditorSelectionInteraction,
  type EditorSelectionItem,
  type EditorSelectionSnapshot,
  type SequenceNodePathInfo,
  type TimelineKeyframeProp,
} from "@remotion/sdk";
import {
  getNodeProps,
  type CodemodProject,
  type NodeProps,
} from "@remotion/codemods";
import type {
  CanUpdateSequencePropStatusKeyframed,
  InteractivitySchema,
  InteractivitySchemaField,
  VideoConfigValues,
} from "remotion";
import { getNodeReference, type ResolvedLayer } from "../layers/layers";
import {
  getFieldLabel,
  getLayerSchema,
  getVisibleFields,
} from "../inspector/schemas";

export type KeyframedProp = TimelineKeyframeProp & {
  layer: ResolvedLayer;
  label: string;
  field: InteractivitySchemaField;
  propStatus: CanUpdateSequencePropStatusKeyframed;
  keyframes: EditorKeyframe[];
  easingSegments: EditorKeyframeEasingSegment[];
  rowNodePathInfo: SequenceNodePathInfo;
};

export type KeyframeSelectionItem = Extract<
  EditorSelectionItem,
  { type: "keyframe" }
>;

export type EasingSelectionItem = Extract<
  EditorSelectionItem,
  { type: "easing" }
>;

export const getKeyframeSelectionItem = (
  prop: Pick<KeyframedProp, "rowNodePathInfo">,
  frame: number,
): KeyframeSelectionItem => ({
  type: "keyframe",
  nodePathInfo: prop.rowNodePathInfo,
  frame,
});

export const getEasingSelectionItem = (
  prop: Pick<KeyframedProp, "rowNodePathInfo">,
  segment: EditorKeyframeEasingSegment,
): EasingSelectionItem => ({
  type: "easing",
  nodePathInfo: prop.rowNodePathInfo,
  fromFrame: segment.fromFrame,
  toFrame: segment.toFrame,
  segmentIndex: segment.segmentIndex,
});

export type KeyframeSelectableItem =
  | KeyframeSelectionItem
  | EasingSelectionItem;

const getKeyframeRowKey = (nodePathInfo: SequenceNodePathInfo) =>
  getEditorSelectionItemKey(
    getKeyframeSelectionItem({ rowNodePathInfo: nodePathInfo }, 0),
  );

export const areKeyframeSelectableItemsEqual = (
  a: KeyframeSelectableItem,
  b: KeyframeSelectableItem,
): boolean => {
  if (
    a.type !== b.type ||
    getKeyframeRowKey(a.nodePathInfo) !== getKeyframeRowKey(b.nodePathInfo)
  ) {
    return false;
  }

  if (a.type === "keyframe" && b.type === "keyframe") {
    return a.frame === b.frame;
  }

  return (
    a.type === "easing" &&
    b.type === "easing" &&
    a.fromFrame === b.fromFrame &&
    a.toFrame === b.toFrame &&
    a.segmentIndex === b.segmentIndex
  );
};

export const getKeyframeSelectableItems = (
  keyframedProps: readonly Pick<
    KeyframedProp,
    "rowNodePathInfo" | "keyframes" | "easingSegments"
  >[],
): KeyframeSelectableItem[] =>
  keyframedProps.flatMap((prop) =>
    prop.keyframes.flatMap((keyframe, index) => {
      const nextKeyframe = prop.keyframes[index + 1];
      const segment =
        nextKeyframe === undefined
          ? undefined
          : prop.easingSegments.find(
              (candidate) =>
                candidate.fromFrame === keyframe.frame &&
                candidate.toFrame === nextKeyframe.frame,
            );
      return [
        getKeyframeSelectionItem(prop, keyframe.frame),
        ...(segment ? [getEasingSelectionItem(prop, segment)] : []),
      ];
    }),
  );

const areKeyframeSelectionTypesCompatible = (
  firstType: EditorSelectionItem["type"],
  secondType: EditorSelectionItem["type"],
) =>
  firstType === secondType ||
  (firstType === "keyframe" && secondType === "easing") ||
  (firstType === "easing" && secondType === "keyframe");

const getKeyframeSelectionAnchor = (
  selectedItems: readonly EditorSelectionItem[],
  previousAnchor: EditorSelectionItem | null,
  targetType: EditorSelectionItem["type"],
): KeyframeSelectableItem | null => {
  if (
    previousAnchor &&
    previousAnchor.type === targetType &&
    (previousAnchor.type === "keyframe" || previousAnchor.type === "easing")
  ) {
    return previousAnchor;
  }

  for (let i = selectedItems.length - 1; i >= 0; i--) {
    const candidate = selectedItems[i];
    if (
      candidate.type === targetType &&
      (candidate.type === "keyframe" || candidate.type === "easing")
    ) {
      return candidate;
    }
  }

  return null;
};

export const getKeyframeSelectionAfterInteraction = ({
  currentState,
  clickedItem,
  interaction,
  allSelectableItems,
}: {
  readonly currentState: EditorSelectionSnapshot;
  readonly clickedItem: KeyframeSelectableItem;
  readonly interaction: EditorSelectionInteraction;
  readonly allSelectableItems: readonly KeyframeSelectableItem[];
}): EditorSelectionSnapshot => {
  const { selectedItems, anchor: previousAnchor } = currentState;
  const nextAnchor = getKeyframeSelectionAnchor(
    selectedItems,
    previousAnchor,
    clickedItem.type,
  );

  if (interaction.mode === "range" && nextAnchor) {
    const orderedOfType = allSelectableItems.filter(
      (item) => item.type === clickedItem.type,
    );
    const anchorIndex = orderedOfType.findIndex((item) =>
      areKeyframeSelectableItemsEqual(item, nextAnchor),
    );
    const clickedIndex = orderedOfType.findIndex((item) =>
      areKeyframeSelectableItemsEqual(item, clickedItem),
    );
    if (anchorIndex === -1 || clickedIndex === -1) {
      return { selectedItems: [clickedItem], anchor: nextAnchor };
    }

    const [from, to] =
      anchorIndex < clickedIndex
        ? [anchorIndex, clickedIndex]
        : [clickedIndex, anchorIndex];
    return {
      selectedItems: orderedOfType.slice(from, to + 1),
      anchor: nextAnchor,
    };
  }

  if (interaction.mode === "toggle") {
    const compatibleItems = selectedItems.filter(
      (item): item is KeyframeSelectableItem =>
        (item.type === "keyframe" || item.type === "easing") &&
        areKeyframeSelectionTypesCompatible(item.type, clickedItem.type),
    );
    if (
      compatibleItems.some((item) =>
        areKeyframeSelectableItemsEqual(item, clickedItem),
      )
    ) {
      const toggledSelection = compatibleItems.filter(
        (item) => !areKeyframeSelectableItemsEqual(item, clickedItem),
      );
      return {
        selectedItems: toggledSelection,
        anchor: toggledSelection.length === 0 ? null : clickedItem,
      };
    }

    const orderedCompatibleItems = allSelectableItems.filter((item) =>
      areKeyframeSelectionTypesCompatible(item.type, clickedItem.type),
    );
    const getSelectableIndex = (item: KeyframeSelectableItem) =>
      orderedCompatibleItems.findIndex((candidate) =>
        areKeyframeSelectableItemsEqual(candidate, item),
      );
    const extendedSelection = [...compatibleItems, clickedItem].sort(
      (a, b) => getSelectableIndex(a) - getSelectableIndex(b),
    );
    return {
      selectedItems: extendedSelection,
      anchor: clickedItem,
    };
  }

  return {
    selectedItems: [clickedItem],
    anchor: clickedItem,
  };
};

const findField = (
  schema: InteractivitySchema,
  key: string,
): InteractivitySchemaField | null => {
  if (schema[key]) {
    return schema[key];
  }

  for (const field of Object.values(schema)) {
    if (field.type !== "enum") continue;
    for (const variant of Object.values(field.variants)) {
      const nested = findField(variant, key);
      if (nested) return nested;
    }
  }

  return null;
};

export const getKeyframedProps = ({
  layers,
  project,
  videoConfig,
}: {
  layers: readonly ResolvedLayer[];
  project: CodemodProject;
  videoConfig: VideoConfigValues;
}): KeyframedProp[] => {
  return layers.flatMap((layer): KeyframedProp[] => {
    const node = getNodeReference(layer.selectionItem);
    if (!node) {
      return [];
    }

    const { track, nodePathInfo } = layer;
    const { controls, effects } = track.sequence;
    const layerSchema = getLayerSchema(layer) ?? {};
    let source: NodeProps;
    try {
      source = getNodeProps({
        project,
        node,
        keys: getVisibleFields(layerSchema).map(({ key }) => key),
      });
    } catch {
      return [];
    }

    const groups = [
      {
        effectIndex: null,
        schema: layerSchema,
        props: source.props,
        auxiliaryKeys: ["controls"],
        labelPrefix: "",
      },
      ...source.effects.flatMap((effect) => {
        const definition = effects[effect.effectIndex];
        return effect.canUpdate && definition
          ? [
              {
                effectIndex: effect.effectIndex,
                schema: definition.schema,
                props: effect.props,
                auxiliaryKeys: ["effects", String(effect.effectIndex)],
                labelPrefix: `${definition.label} `,
              },
            ]
          : [];
      }),
    ];

    return groups.flatMap(
      ({ effectIndex, schema, props, auxiliaryKeys, labelPrefix }) =>
        Object.entries(
          getEditorPropStatuses({
            props,
            videoConfig: controls?.videoConfigValues ?? videoConfig,
            includeCallbackKeyframes: true,
          }),
        ).flatMap(([key, propStatus]): KeyframedProp[] => {
          const field = findField(schema, key);
          if (
            propStatus.status !== "keyframed" ||
            !field ||
            field.type === "hidden"
          ) {
            return [];
          }

          return [
            {
              layer,
              nodePathInfo,
              effectIndex,
              track,
              schema,
              key,
              propStatus,
              field,
              label: `${labelPrefix}${getFieldLabel(key, field)}`,
              keyframes: getEditorKeyframes({ track, propStatus }),
              easingSegments: getEditorKeyframeEasingSegments({
                track,
                schema,
                key,
                propStatus,
              }),
              rowNodePathInfo: {
                ...nodePathInfo,
                auxiliaryKeys: [...auxiliaryKeys, key],
              },
            },
          ];
        }),
    );
  });
};

export const getSelectedKeyframes = (
  selectedItems: readonly EditorSelectionItem[],
): KeyframeSelectionItem[] =>
  selectedItems.filter(
    (item): item is KeyframeSelectionItem => item.type === "keyframe",
  );

export const getSelectedEasings = (
  selectedItems: readonly EditorSelectionItem[],
): EasingSelectionItem[] =>
  selectedItems.filter(
    (item): item is EasingSelectionItem => item.type === "easing",
  );

export const findKeyframedProp = (
  props: readonly KeyframedProp[],
  item: Pick<KeyframeSelectionItem, "nodePathInfo">,
): KeyframedProp | null => {
  const getRowKey = (rowNodePathInfo: SequenceNodePathInfo) =>
    getEditorSelectionItemKey(getKeyframeSelectionItem({ rowNodePathInfo }, 0));
  const rowKey = getRowKey(item.nodePathInfo);
  return (
    props.find((prop) => getRowKey(prop.rowNodePathInfo) === rowKey) ?? null
  );
};

export const getEasingChanges = ({
  items,
  keyframedProps,
  easing,
}: {
  items: readonly EasingSelectionItem[];
  keyframedProps: readonly KeyframedProp[];
  easing: EditorKeyframeEasing;
}): EditorKeyframeChange[] =>
  items.flatMap((item) => {
    const prop = findKeyframedProp(keyframedProps, item);
    const change =
      prop &&
      getEditorKeyframeEasingChange({
        nodePathInfo: prop.nodePathInfo,
        effectIndex: prop.effectIndex,
        schema: prop.schema,
        key: prop.key,
        propStatus: prop.propStatus,
        segmentIndex: item.segmentIndex,
        easing,
      });
    return change ? [change] : [];
  });
