import clsx from 'clsx';
import { NAG_GLYPH, type LearnNode } from '../../models/learn';

/** "12." for a white move, "12..." for black; the number comes from the position after the move. */
export function moveNumberLabel(node: Pick<LearnNode, 'fen'>, forceBlack: boolean): string | null {
  const [, stm, , , , full] = node.fen.split(' ');
  const n = Number(full) || 1;
  if (stm === 'b') return `${n}.`; // white just moved
  return forceBlack ? `${n - 1}...` : null;
}

/** "6.?" / "6...?": the move still to find from the position `fen`. */
export function holeLabel(fen: string): string {
  const [, stm, , , , full] = fen.split(' ');
  const n = Number(full) || 1;
  return stm === 'b' ? `${n}...?` : `${n}.?`;
}

function glyphs(node: Pick<LearnNode, 'nags'>): string {
  return (node.nags ?? []).map((n) => NAG_GLYPH[n] ?? '').join('');
}

/** The moves that reach the chapter's start position (`LearnChapter.leadIn`). */
export type LeadInMove = { san: string; uci: string; fen: string };

interface TreeProps {
  selectedId: string | null;
  onSelect: (node: LearnNode) => void;
  /**
   * `inline` (the /learn explorer): moves run as text with their comments.
   * `lesson` (the lesson player): every move is its own button with its
   * number, comments stay out (the instruction shows them), and only
   * revealed moves show.
   */
  variant?: 'inline' | 'lesson';
  /** Lesson: whether a move may show yet (the spoiler guard). Default: all. */
  isRevealed?: (node: LearnNode) => boolean;
  /** Lesson: the position whose next move is to find ('root' or a node id); a hole stands in for it. */
  holeAt?: string | null;
}

const LESSON_TOKEN =
  'inline-flex items-center min-h-8 px-2 border-[1.5px] font-mono text-[13px] font-semibold text-text-primary transition-colors';
const lessonTokenState = (on: boolean) =>
  on ? 'bg-gold-light/40 border-gold-dark' : 'border-text-primary/20 hover:border-text-primary/60';

function MoveToken({
  node,
  forceNumber,
  selectedId,
  onSelect,
  variant,
}: Pick<TreeProps, 'selectedId' | 'onSelect' | 'variant'> & { node: LearnNode; forceNumber: boolean }) {
  const lesson = variant === 'lesson';
  const num = moveNumberLabel(node, lesson || forceNumber);
  const on = selectedId === node.id;
  return (
    <>
      <button
        type="button"
        onClick={() => onSelect(node)}
        data-node-id={node.id}
        data-testid={lesson ? 'lesson-move' : undefined}
        aria-current={on ? 'true' : undefined}
        className={
          lesson
            ? clsx(LESSON_TOKEN, lessonTokenState(on))
            : clsx('font-mono px-1 rounded-none transition-colors', on ? 'bg-accent/30 text-text-primary' : 'hover:bg-accent/15')
        }
      >
        {lesson ? (
          // One text run, so the move reads (and is named) "6.e5!".
          `${num ?? ''}${node.san}${glyphs(node)}`
        ) : (
          <>
            {num && <span className="mr-0.5 text-text-secondary">{num}</span>}
            {node.san}
            {glyphs(node)}
          </>
        )}
      </button>
      {!lesson && node.comment && <span className="text-text-secondary text-xs mx-1">{node.comment}</span>}
    </>
  );
}

function Hole({ fen }: { fen: string }) {
  return (
    <span className={clsx(LESSON_TOKEN, 'border-dashed border-gold-dark bg-gold-light/30')} data-testid="lesson-move-hole">
      {holeLabel(fen)}
    </span>
  );
}

/**
 * Render the alternatives at a position: the first continues the current line
 * inline, the rest are indented beneath it (each continuing to its own end).
 */
function renderSeq(
  options: LearnNode[],
  forceNumber: boolean,
  parent: { key: string; fen: string },
  props: TreeProps,
): JSX.Element[] {
  const out: JSX.Element[] = [];
  const shown = props.isRevealed ?? (() => true);
  const lesson = props.variant === 'lesson';
  let opts = options;
  let force = forceNumber;
  let at = parent;
  for (;;) {
    if (props.holeAt != null && props.holeAt === at.key) {
      out.push(<Hole key={`${at.key}-hole`} fen={at.fen} />);
      break;
    }
    const visible = opts.filter(shown);
    if (visible.length === 0) break;
    const [main, ...alts] = visible;
    out.push(<MoveToken key={main.id} node={main} forceNumber={force} {...props} />);
    if (alts.length > 0) {
      const from = at;
      out.push(
        <div
          key={`${main.id}-alts`}
          className={clsx('w-full flex flex-col gap-1 pl-3 border-l-2 border-text-primary/15 my-1', lesson && 'ml-2')}
        >
          {alts.map((alt) => (
            <div key={alt.id} className={clsx('flex flex-wrap', lesson ? 'items-center gap-1' : 'items-baseline')}>
              {renderSeq([alt], true, from, props)}
            </div>
          ))}
        </div>,
      );
    }
    // Re-print the move number after a comment or a variation block.
    force = alts.length > 0 || !!main.comment;
    at = { key: main.id, fen: main.fen };
    opts = main.children;
  }
  return out;
}

export function MoveTree({
  moves,
  startFen,
  leadIn,
  selectedLeadIn,
  onSelectLeadIn,
  ...props
}: TreeProps & {
  moves: LearnNode[];
  /** The chapter's start position (numbers a hole at the root). */
  startFen?: string;
  /** Lesson: the lead-in moves, shown first and clickable. */
  leadIn?: LeadInMove[];
  selectedLeadIn?: number | null;
  onSelectLeadIn?: (index: number) => void;
}) {
  const lesson = props.variant === 'lesson';
  if (!lesson && moves.length === 0) return <p className="text-text-secondary text-sm">No moves in this chapter.</p>;
  return (
    <div
      className={clsx('flex flex-wrap gap-y-1 text-sm leading-relaxed', lesson ? 'items-center gap-x-1' : 'items-baseline')}
      data-testid="move-tree"
    >
      {leadIn?.map((m, i) => (
        <button
          key={`lead-${i}`}
          type="button"
          onClick={() => onSelectLeadIn?.(i)}
          data-testid="lesson-move"
          aria-current={selectedLeadIn === i ? 'true' : undefined}
          className={clsx(LESSON_TOKEN, lessonTokenState(selectedLeadIn === i))}
        >
          {`${moveNumberLabel(m, true) ?? ''}${m.san}`}
        </button>
      ))}
      {renderSeq(moves, true, { key: 'root', fen: startFen ?? '' }, props)}
    </div>
  );
}
