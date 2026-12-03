import { ICONS, type IconName } from './icons.ts';

type Props = {
  class?: string;
  text?: string;
  label?: string;
  title?: string;
  role?: string;
  id?: string;
  hidden?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  live?: 'polite' | 'assertive';
  onClick?: (event: MouseEvent) => void;
  attrs?: Record<string, string>;
};

export type Child = Node | string | null | undefined | false;

export const h = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.text !== undefined) el.textContent = props.text;
  if (props.label) el.setAttribute('aria-label', props.label);
  if (props.title) el.title = props.title;
  if (props.role) el.setAttribute('role', props.role);
  if (props.id) el.id = props.id;
  if (props.hidden) el.hidden = true;
  if (props.live) el.setAttribute('aria-live', props.live);
  if (props.disabled && el instanceof HTMLButtonElement) el.disabled = true;
  if (props.pressed !== undefined)
    el.setAttribute('aria-pressed', String(props.pressed));
  for (const [key, value] of Object.entries(props.attrs ?? {})) {
    // Inline style attributes may be blocked by policy; script styles are not.
    if (key === 'style') el.style.cssText = value;
    else el.setAttribute(key, value);
  }
  const { onClick } = props;
  if (onClick) {
    el.addEventListener('click', (event) => {
      if (event instanceof MouseEvent) onClick(event);
    });
  }
  if (el instanceof HTMLButtonElement) el.type = 'button';
  el.append(
    ...children.filter(
      (c): c is Node | string => c !== null && c !== undefined && c !== false
    )
  );
  return el;
};

export const replace = (el: Element, ...children: Child[]): void => {
  el.replaceChildren(
    ...children.filter(
      (c): c is Node | string => c !== null && c !== undefined && c !== false
    )
  );
};

export const img = (src: string, alt: string, cls = ''): HTMLImageElement => {
  const el = document.createElement('img');
  el.src = src;
  el.alt = alt;
  el.decoding = 'async';
  el.draggable = false;
  if (cls) el.className = cls;
  return el;
};

const NS = 'http://www.w3.org/2000/svg';

export const icon = (name: IconName, cls = ''): SVGSVGElement => {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `icon ${cls}`.trim());
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name]);
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('fill-rule', 'evenodd');
  svg.append(path);
  return svg;
};

/** An inline SVG drawn from a raw path in a 24 box (used for stamp motifs). */
export const pathSvg = (
  d: string,
  cls: string,
  fill = 'currentColor'
): SVGSVGElement => {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', fill);
  path.setAttribute('fill-rule', 'evenodd');
  svg.append(path);
  return svg;
};

export type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger' | 'teal';

export const button = (
  text: string,
  kind: ButtonKind,
  onClick: (event: MouseEvent) => void,
  extra: Props & { icon?: IconName } = {}
): HTMLButtonElement =>
  h(
    'button',
    { ...extra, class: `btn btn-${kind} ${extra.class ?? ''}`.trim(), onClick },
    extra.icon ? icon(extra.icon) : null,
    h('span', { text })
  );

export const iconButton = (
  name: IconName,
  label: string,
  onClick: (event: MouseEvent) => void,
  cls = ''
): HTMLButtonElement =>
  h(
    'button',
    { class: `icon-btn ${cls}`.trim(), label, title: label, onClick },
    icon(name)
  );

export const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n} ${n === 1 ? one : many}`;

export const ordinalHand = (n: number): string => `safe hand #${n}`;

export type PillKind = 'cream' | 'yellow' | 'green' | 'red';

/** A cream clay pill with an icon and text; status never by colour alone. */
export const pill = (
  text: string,
  kind: PillKind,
  glyph: IconName | 'check',
  sub?: Node | string
): HTMLElement =>
  h(
    'span',
    { class: `pill ${kind} ${sub ? 'wrap' : ''}`.trim() },
    glyph === 'check'
      ? h('span', { class: 'ck' }, icon('check'))
      : h('span', { class: 'pi' }, icon(glyph)),
    h('span', {}, text, sub ? h('small', {}, sub) : null)
  );

const TABS = {
  1: 'Incoming',
  2: 'Soft catch',
  3: 'Prepare the handoff',
  4: 'Keep it going',
} as const;

/** A numbered red felt state tab (SRS §3.1's four states). */
export const tab = (n: 1 | 2 | 3 | 4, text: string = TABS[n]): HTMLElement =>
  h('div', { class: 'tab felt' }, h('b', { text: String(n) }), text);
