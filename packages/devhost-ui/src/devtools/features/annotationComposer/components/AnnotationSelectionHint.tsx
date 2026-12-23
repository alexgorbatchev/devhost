import { useEffect, useRef, useState, type JSX } from "react";

interface IAnnotationSelectionHintProps {
  isVisible: boolean;
  text?: string;
}

const EDGE_GAP = 8;

/** Pointer-following instructions for element selection and drawing, outside the chat layout. */
export function AnnotationSelectionHint({
  isVisible,
  text = "click to mark elements",
}: IAnnotationSelectionHintProps): JSX.Element {
  const hintReference = useRef<HTMLDivElement | null>(null);
  const [point, setPoint] = useState({ x: 12, y: 80 });
  useEffect(() => {
    if (!isVisible) return;
    const move = (event: PointerEvent): void => {
      const width = hintReference.current?.offsetWidth ?? 0;
      setPoint({
        x: Math.max(EDGE_GAP, Math.min(event.clientX + 12, window.innerWidth - width - EDGE_GAP)),
        y: Math.min(event.clientY + 20, window.innerHeight - 64),
      });
    };
    document.addEventListener("pointermove", move, true);
    return () => document.removeEventListener("pointermove", move, true);
  }, [isVisible]);
  return (
    <div
      ref={hintReference}
      aria-label="Annotation selection"
      className="devhost-fade pointer-events-none fixed z-(--devhost-z-annotation-controls) flex w-max max-w-[calc(100vw-16px)] items-baseline gap-2 rounded-md border border-edge bg-card px-2 py-1 text-sm text-card-foreground shadow-frame"
      style={{ left: point.x, top: point.y }}
      data-devhost-capture-exclude=""
      data-devhost-annotation-controls=""
      data-testid="AnnotationSelectionHint"
      hidden={!isVisible}
      role="status"
    >
      <strong>Annotate</strong>
      <span>{text}</span>
    </div>
  );
}
