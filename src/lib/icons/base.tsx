import type { SVGProps } from 'react';

/**
 * HACKER KOMBAT — рендерер иконок без lucide в рантайме.
 *
 * lucide привозил на каждую иконку фабрику `createLucideIcon("Flame", __iconNode)`:
 * имя иконки, объекты атрибутов с `key`, вызовы createElement на каждый элемент и
 * общую машинерию (Icon, forwardRef, mergeClasses, hasA11yProp). Здесь остаётся
 * только контур: строка разметки + этот рендерер.
 *
 * Почему каждая иконка — отдельный файл, а не ключ в общем словаре: Vite/Rollup
 * делает чанк на модуль. Один общий модуль с 95 контурами уезжал бы в стартовый
 * чанк целиком (проверено: в entry попадала иконка Crown из ProfilePage), а с
 * файлом на иконку в чанк попадают только те, что реально рисует этот экран.
 */
export type IconProps = SVGProps<SVGSVGElement> & { size?: number | string };

export function icon(inner: string) {
  const Component = ({ size = 24, strokeWidth = 2, ...rest }: IconProps) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
      // Разметка статична и лежит в этом же каталоге — пользовательских строк тут нет.
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  );
  return Component;
}
