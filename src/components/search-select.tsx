import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
  type SelectHTMLAttributes,
} from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { registerBackOverlay } from "@/lib/mobile/back-handlers";

/** `keywords` (an option's `data-keywords`) are searched but not shown. */
type Option = { value: string; label: string; disabled: boolean; keywords?: string };
function text(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) =>
      isValidElement<{ children?: ReactNode }>(child) ? text(child.props.children) : String(child),
    )
    .join("");
}
function readOptions(children: ReactNode, group = "", inheritedDisabled = false): Option[] {
  return Children.toArray(children).flatMap((child) => {
    if (
      !isValidElement<{
        children?: ReactNode;
        value?: string | number;
        label?: string;
        disabled?: boolean;
        hidden?: boolean;
        "data-keywords"?: string;
      }>(child)
    )
      return [];
    if (child.type === Fragment) return readOptions(child.props.children, group, inheritedDisabled);
    if (child.type === "optgroup")
      return readOptions(
        child.props.children,
        child.props.label ?? "",
        inheritedDisabled || !!child.props.disabled,
      );
    if (child.type !== "option" || child.props.hidden) return [];
    const label = child.props.label ?? text(child.props.children);
    return [
      {
        value: String(child.props.value ?? label),
        label: group ? `${group} · ${label}` : label,
        disabled: inheritedDisabled || !!child.props.disabled,
        ...(child.props["data-keywords"] ? { keywords: child.props["data-keywords"] } : {}),
      },
    ];
  });
}
const normalize = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** Lists longer than this get a search box (UI audit S1). */
const SEARCH_FROM = 12;
const coarsePointer = () =>
  typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
/** A record picker with search, touch targets and keyboard selection. Native option values remain unchanged. */
export function SearchSelect({
  value,
  defaultValue,
  onValueChange,
  children,
  className,
  disabled,
  required,
  name,
  id,
  "aria-label": label,
  "aria-labelledby": labelledBy,
  tone = "dark",
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "multiple"> & {
  onValueChange: (value: string) => void;
  tone?: "dark" | "paper";
}) {
  const options = useMemo(() => readOptions(children), [children]);
  const searchable = options.length > SEARCH_FROM;
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [limit, setLimit] = useState(60),
    [active, setActive] = useState(0);
  const [viewport, setViewport] = useState<{ width: number; height: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null),
    input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null),
    content = useRef<HTMLDivElement>(null);
  // Android Back closes the open picker before the dialog or screen behind it (design M3).
  useEffect(() => {
    if (!open || disabled) return;
    const close = () => {
      setOpen(false);
      setQuery("");
    };
    return registerBackOverlay({ close, element: () => content.current });
  }, [open, disabled]);
  useEffect(() => {
    if (!open || disabled) return;
    const visible = window.visualViewport;
    const measure = () =>
      setViewport({
        width: visible?.width ?? window.innerWidth,
        height: visible?.height ?? window.innerHeight,
      });
    measure();
    visible?.addEventListener("resize", measure);
    window.addEventListener("resize", measure);
    return () => {
      visible?.removeEventListener("resize", measure);
      window.removeEventListener("resize", measure);
    };
  }, [open, disabled]);
  const listId = useId(),
    current = String(value ?? defaultValue ?? "");
  const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
  const matches = options.filter((o) =>
    terms.every((t) => normalize(o.keywords ? `${o.label} ${o.keywords}` : o.label).includes(t)),
  );
  const shown = matches.slice(0, limit),
    selected = options.find((o) => o.value === current);
  function choose(option: Option) {
    if (option.disabled || disabled) return;
    onValueChange(option.value);
    setOpen(false);
  }
  return (
    <Popover.Root
      modal
      open={open && !disabled}
      onOpenChange={(next) => {
        setOpen(next);
        setQuery("");
        setActive(0);
        setLimit(60);
      }}
    >
      <div className="record-select">
        <Popover.Trigger asChild>
          <button
            ref={button}
            id={id}
            type="button"
            role="combobox"
            data-value={current}
            aria-label={label}
            aria-labelledby={labelledBy}
            aria-controls={listId}
            aria-expanded={open && !disabled}
            aria-haspopup="listbox"
            aria-required={required}
            disabled={disabled}
            className={cn(
              "record-select-trigger",
              tone === "paper" && "record-select-paper",
              className,
            )}
          >
            <span>{selected?.label ?? "Choose a record"}</span>
            <ChevronDown size={18} aria-hidden="true" />
          </button>
        </Popover.Trigger>
        {/* Retain native form validity without exposing a second picker to assistive technology. */}
        <select
          className="sr-only"
          aria-hidden="true"
          aria-label="Native record selection"
          tabIndex={-1}
          value={current}
          name={name}
          required={required}
          disabled={disabled}
          onChange={(e) => onValueChange(e.target.value)}
          onInvalid={(e) => {
            e.preventDefault();
            button.current?.focus();
            setOpen(true);
          }}
        >
          {children}
        </select>
      </div>
      <Popover.Portal
        container={
          button.current?.closest('dialog, [role="dialog"], [role="alertdialog"]') ?? undefined
        }
      >
        <Popover.Content
          ref={content}
          className="record-select-menu"
          style={
            viewport
              ? ({
                  "--record-select-visible-width": `${Math.max(0, viewport.width - 24)}px`,
                  "--record-select-visible-height": `${Math.max(0, viewport.height - 24)}px`,
                } as CSSProperties)
              : undefined
          }
          sideOffset={6}
          collisionPadding={12}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            // Short lists need no search box; touch screens don't raise the keyboard on open
            // (UI audit S1, 2026-12-09). The list itself takes focus and keys.
            if (searchable && !coarsePointer()) input.current?.focus({ preventScroll: true });
            else list.current?.focus({ preventScroll: true });
          }}
          onKeyDown={(e) => {
            // Keys from the search box or the list (short lists have no search box).
            if (e.target !== input.current && e.target !== list.current) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const direction = e.key === "ArrowDown" ? 1 : -1;
              let next = active;
              for (let i = 0; i < shown.length; i++) {
                next = (next + direction + shown.length) % shown.length;
                if (!shown[next].disabled) break;
              }
              setActive(next);
              const option = document.getElementById(`${listId}-${next}`);
              if (option && list.current) {
                const row = option.getBoundingClientRect(),
                  bounds = list.current.getBoundingClientRect();
                if (row.top < bounds.top) list.current.scrollTop += row.top - bounds.top;
                else if (row.bottom > bounds.bottom)
                  list.current.scrollTop += row.bottom - bounds.bottom;
              }
            }
            if (e.key === "Enter") {
              e.preventDefault();
              if (shown[active]) choose(shown[active]);
            }
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            button.current?.focus({ preventScroll: true });
          }}
        >
          {searchable && (
            <div className="record-select-search">
              <Search size={18} aria-hidden="true" />
              <input
                ref={input}
                role="combobox"
                aria-label={label ? `Search ${label}` : "Search options"}
                aria-autocomplete="list"
                aria-controls={listId}
                aria-expanded="true"
                aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
                placeholder="Type to search…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                  setLimit(60);
                }}
              />
            </div>
          )}
          <div
            ref={list}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
            aria-label={label ?? "Records"}
            className="record-select-options"
          >
            {shown.map((o, i) => (
              <button
                id={`${listId}-${i}`}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={o.value === current}
                disabled={o.disabled}
                data-active={i === active}
                data-value={o.value}
                key={o.value}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(o)}
              >
                <span>{o.label}</span>
                {o.value === current && <Check size={18} aria-hidden="true" />}
              </button>
            ))}
            {!matches.length && <p>No matching records.</p>}
          </div>
          {shown.length < matches.length && (
            <button
              type="button"
              className="record-select-more"
              onClick={() => setLimit(limit + 60)}
            >
              Show more results ({matches.length - shown.length} remaining)
            </button>
          )}
          <p className="record-select-count" role="status">
            {matches.length} {matches.length === 1 ? "result" : "results"}
          </p>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
