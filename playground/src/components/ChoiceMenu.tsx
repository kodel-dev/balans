import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

interface Option { value: string; label: string; disabled?: boolean }
interface Props {
  label: string;
  ariaLabel?: string;
  value: string;
  options: Option[];
  disabled?: boolean;
  className?: string;
  onChange(value: string): void;
}

export function ChoiceMenu({ label, ariaLabel, value, options, disabled, className, onChange }: Props) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  const [open, setOpen] = useState(false);
  const selected = options.findIndex(option => option.value === value);
  const enabled = options.map((option, index) => option.disabled ? -1 : index).filter(index => index >= 0);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const anchor = trigger.current?.getBoundingClientRect();
      const menu = panel.current;
      if (!anchor || !menu) return;
      const viewport = window.visualViewport;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const bottom = top + (viewport?.height ?? innerHeight) - 16;
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const right = left + (viewport?.width ?? innerWidth) - 16;
      if (anchor.bottom <= top || anchor.top >= bottom) {
        setOpen(false);
        return;
      }
      menu.style.maxHeight = "none";
      menu.style.minWidth = Math.min(anchor.width, right - left) + "px";
      menu.style.maxWidth = Math.min(260, right - left) + "px";
      const natural = menu.scrollHeight + 2;
      const below = Math.max(0, bottom - anchor.bottom - 6);
      const above = Math.max(0, anchor.top - top - 6);
      const up = natural > below && above > below;
      const height = Math.min(natural, up ? above : below);
      menu.style.maxHeight = height + "px";
      menu.style.top = (up ? anchor.top - 6 - height : anchor.bottom + 6) + "px";
      const width = menu.getBoundingClientRect().width;
      menu.style.left = Math.max(left, Math.min(anchor.left, right - width)) + "px";
      menu.dataset.direction = up ? "up" : "down";
    }
    place();
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && panel.current?.contains(event.target)) return;
      place();
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [open]);

  function show(index: number) {
    if (disabled) return;
    setOpen(true);
    requestAnimationFrame(() => items.current[index]?.focus({ preventScroll: true }));
  }
  function close(restore = false) {
    setOpen(false);
    if (restore) trigger.current?.focus({ preventScroll: true });
  }
  function choose(option: Option) {
    if (option.disabled) return;
    close(true);
    if (option.value !== value) onChange(option.value);
  }
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && open) { event.preventDefault(); close(true); return; }
    if (event.key === "Tab") { close(); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (!enabled.length) return;
    const focused = items.current.indexOf(document.activeElement as HTMLButtonElement);
    const position = enabled.indexOf(open ? focused : selected);
    const next = event.key === "Home" ? enabled[0] : event.key === "End" ? enabled.at(-1)
      : enabled[(Math.max(0, position) + (event.key === "ArrowDown" ? 1 : enabled.length - 1)) % enabled.length];
    if (next !== undefined) show(next);
  }

  return <div ref={root} className={`control-label choice-wrap ${className ?? ""}`} onKeyDown={keys}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) close(); }}>
    <span id={id + "-label"}>{label}</span>
    <button ref={trigger} type="button" className="choice-trigger" aria-label={ariaLabel ?? label}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id + "-options" : undefined}
      disabled={disabled} onClick={() => open ? close() : show(enabled.includes(selected) ? selected : enabled[0] ?? 0)}>
      <span>{options[selected]?.label ?? value}</span>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
    {open && <div ref={panel} className="choice-menu" id={id + "-options"} role="listbox" aria-labelledby={id + "-label"}>
      {options.map((option, index) => <button ref={element => { items.current[index] = element; }} type="button"
        key={option.value} role="option" aria-selected={value === option.value} disabled={option.disabled} tabIndex={-1}
        onClick={() => choose(option)}><span>{option.label}</span>{value === option.value && <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="m3 8 3 3 7-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}</button>)}
    </div>}
  </div>;
}
