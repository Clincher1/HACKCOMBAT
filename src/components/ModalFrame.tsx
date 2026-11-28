import { motion, useDragControls } from 'framer-motion';
import React from 'react';

/**
 * HACKER KOMBAT — каркас модала с инвариантом «подложка = только вместе с карточкой»
 * (v5.6-fix).
 *
 * Зачем: затемняющая подложка (`fixed inset-0 bg-black/…`) без видимой карточки
 * — это полноэкранный слой, который блокирует тапы и выглядит как зависшая
 * игра. Такое уже случалось (desk-overlay баг): состояние модала считалось
 * «открытым», а содержимое не рендерилось. Теперь это невозможно структурно:
 *
 *   1) `open === false`  → ничего не рендерится (ни подложки, ни карточки);
 *   2) `children` пустой (null / undefined / false / пустая строка) → тоже
 *      ничего: без карточки подложки не существует;
 *   3) подложка и карточка всегда в одном дереве, поэтому их невозможно
 *      «рассинхронизировать» условным рендером снаружи.
 *
 * Проверяется scripts/qa/overlays.ts: если в разметке есть маркер подложки
 * (`data-qa-backdrop`), то в ней обязан быть маркер карточки (`data-qa-modal-card`).
 *
 * v1.9 (UX-фикс инвентаря): у каркаса появились ДВА необязательных поведения,
 * которые включаются только явно и не меняют остальные модалы:
 *
 *   • `onBackdropClick` — тап по затемнённой области закрывает окно, а клик по
 *     самой карточке гасится (`stopPropagation`). Без пропа подложка ведёт себя
 *     как раньше: просто затемнение.
 *   • `onDragClose` — у карточки появляется ручка сверху, и свайп вниз ИМЕННО
 *     ЗА НЕЁ закрывает окно (порог `dragCloseThreshold` px). Жест подключён к
 *     framer-motion `dragControls`, поэтому внутренний скролл содержимого не
 *     перехватывается: `dragListener={false}` — тянуть можно только за ручку.
 */

export const MODAL_BACKDROP_ATTR = 'data-qa-backdrop';
export const MODAL_CARD_ATTR = 'data-qa-modal-card';

export interface ModalFrameProps {
  /** Модал открыт. false ⇒ компонент не рендерит НИЧЕГО. */
  open: boolean;
  /** Классы подложки: по умолчанию затемнение + центрирование. */
  backdropClassName?: string;
  /** Классы карточки. */
  cardClassName?: string;
  /** z-index подложки (по умолчанию 50 — как у остальных модалов). */
  zIndex?: number;
  /** Тап по затемнённой области закрывает окно. Не задан — поведение как раньше. */
  onBackdropClick?: () => void;
  /** Свайп вниз за ручку сверху закрывает окно (ручка рисуется только с этим пропом). */
  onDragClose?: () => void;
  /** Порог свайпа в пикселях: ниже — карточка возвращается на место. */
  dragCloseThreshold?: number;
  children?: React.ReactNode;
}

/** Есть ли у детей хоть что-то, что реально отрисуется. */
export function hasRenderableContent(children: React.ReactNode): boolean {
  if (children === null || children === undefined || children === false) return false;
  if (typeof children === 'string') return children.trim().length > 0;
  if (Array.isArray(children)) return children.some((child) => hasRenderableContent(child));
  return true;
}

export const ModalFrame: React.FC<ModalFrameProps> = ({
  open,
  backdropClassName = 'fixed inset-0 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm',
  cardClassName = 'w-full max-w-sm rounded-2xl bg-[var(--ui-panel)] p-5',
  zIndex = 50,
  onBackdropClick,
  onDragClose,
  dragCloseThreshold = 96,
  children,
}) => {
  // Хук вызываем безусловно: ранние return'ы ниже не должны менять порядок хуков.
  const dragControls = useDragControls();
  // Инвариант: без видимой карточки подложка не существует.
  if (!open) return null;
  if (!hasRenderableContent(children)) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className={backdropClassName}
      style={{ zIndex }}
      data-qa-backdrop="true"
      role="dialog"
      aria-modal="true"
      onClick={onBackdropClick}
    >
      <motion.div
        initial={onDragClose ? { y: '100%' } : { scale: 0.9, y: 12 }}
        animate={onDragClose ? { y: 0 } : { scale: 1, y: 0 }}
        exit={onDragClose ? { y: '100%' } : { scale: 0.92, y: 12 }}
        className={cardClassName}
        data-qa-modal-card="true"
        onClick={onBackdropClick ? (event: React.MouseEvent) => event.stopPropagation() : undefined}
        drag={onDragClose ? 'y' : false}
        dragListener={false}
        dragControls={dragControls}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0, bottom: 0.6 }}
        dragSnapToOrigin
        onDragEnd={
          onDragClose
            ? (_event, info) => {
                // Свайп вниз за ручку: короткий жест с ускорением тоже закрывает.
                if (info.offset.y > dragCloseThreshold || info.velocity.y > 720) onDragClose();
              }
            : undefined
        }
      >
        {onDragClose ? (
          <div
            data-qa="modal-drag-handle"
            aria-hidden="true"
            onPointerDown={(event: React.PointerEvent) => dragControls.start(event)}
            className="flex shrink-0 cursor-grab touch-none justify-center pb-1 pt-2 active:cursor-grabbing"
          >
            <span className="h-1.5 w-12 rounded-full bg-[rgba(var(--ui-primary-rgb),0.45)]" />
          </div>
        ) : null}
        {children}
      </motion.div>
    </motion.div>
  );
};

export default ModalFrame;
