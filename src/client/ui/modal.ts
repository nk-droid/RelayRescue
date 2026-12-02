import { h, iconButton } from './dom.ts';

/** A focus-trapping bottom sheet (centred on wide screens). */
export const openModal = (
  title: string,
  ...body: (Node | string | null | false)[]
): { close: () => void; root: HTMLElement } => {
  const app = document.getElementById('app') ?? document.body;
  const before = document.activeElement as HTMLElement | null;
  const heading = h('h2', {
    text: title,
    id: `m-${Math.random().toString(36).slice(2)}`,
  });
  const panel = h(
    'div',
    {
      class: 'modal',
      role: 'dialog',
      attrs: { 'aria-modal': 'true', 'aria-labelledby': heading.id },
    },
    heading,
    ...body
  );
  const back = h('div', { class: 'modal-back' }, panel);
  const close = (): void => {
    back.remove();
    document.removeEventListener('keydown', onKey, true);
    before?.focus?.();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
    if (e.key === 'Tab') {
      const items = [
        ...panel.querySelectorAll<HTMLElement>(
          'button, [href], input, textarea, select'
        ),
      ].filter((el) => !el.hasAttribute('disabled'));
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  panel.prepend(iconButton('close', 'Close', close, 'light close'));
  back.addEventListener('click', (e) => {
    if (e.target === back) close();
  });
  document.addEventListener('keydown', onKey, true);
  app.append(back);
  window.setTimeout(
    () =>
      panel
        .querySelector<HTMLElement>('button:not(.close), input, textarea')
        ?.focus(),
    30
  );
  return { close, root: panel };
};
