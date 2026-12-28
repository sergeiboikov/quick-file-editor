import ui from "@opencode/ui";
import { FIELD_INSET, fieldHeight, LINE_HEIGHT } from "../lib/scroll";
import type { Tab } from "../lib/tabs";

const GUTTER_WIDTH = 12;
const VISIBLE = { left: 0, right: 0, top: 0, bottom: 0 };
/** Out of sight, but still mounted: the host drops the scroll position of what it unmounts. */
const ASIDE = { left: -10_000, right: 10_000, top: 0, bottom: 0 };

/**
 * One tab's text. The field is as tall as its text and never scrolls by itself, so the gutter beside it moves along.
 * The gutter is a `ui.virtualList`, because its `scrollToIndex` is the only way to scroll from code.
 */
export function editorView(key: string, tab: Tab<Editor>, active: boolean, available: number): UiNode {
  const { scroll, lines, editor } = tab;
  const height = fieldHeight(lines, available);
  return ui.box(
    {
      key: `qfe-scroll-${key}`,
      pin: active ? VISIBLE : ASIDE,
      scrollY: true,
      onScroll: ({ y = 0, maxY = 0 }) => {
        scroll.y = y;
        scroll.view = height - maxY;
      },
    },
    [
      ui.row({ w: "full", h: height }, [
        ui.box({ w: GUTTER_WIDTH, h: height, pt: FIELD_INSET }, [
          ui.virtualList({
            // A new key for each jump: the host does not scroll to the same line twice.
            key: `qfe-gutter-${key}-${scroll.jump}`,
            w: GUTTER_WIDTH,
            count: lines,
            estimatedRowHeight: LINE_HEIGHT,
            version: lines,
            scrollY: false,
            scrollToIndex: scroll.line,
            renderRow: () => ui.box({ w: GUTTER_WIDTH, h: LINE_HEIGHT }),
          }),
        ]),
        ui.field({ key: `qfe-field-${key}`, editor, multiline: true, lineNumbers: true, grow: 1, h: height }),
      ]),
    ],
  );
}
