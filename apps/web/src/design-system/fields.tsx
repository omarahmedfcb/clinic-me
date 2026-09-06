import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes, ReactNode } from "react";
import { useId } from "react";
import { cx } from "../lib/cx.ts";

/**
 * Form fields: label, hint, error, and the control itself.
 *
 * Every one of these uses logical properties (`ps-`/`pe-`, `text-start`) rather than left/right, so
 * the same stylesheet serves Arabic and English (ARCHITECTURE.md §2: RTL via CSS logical
 * properties, not a mirrored stylesheet). Nothing here needs a `dir` check.
 */

const CONTROL_BASE =
  "w-full rounded-lg border bg-surface text-ink text-sm px-3 py-2.5 text-start " +
  "placeholder:text-ink-subtle transition-colors " +
  "disabled:bg-surface-sunken disabled:text-ink-subtle disabled:cursor-not-allowed";

function controlTone(invalid: boolean): string {
  return invalid
    ? "border-danger focus:border-danger"
    : "border-border-strong hover:border-ink-subtle focus:border-primary";
}

interface FieldShellProps {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  htmlFor: string;
  children: ReactNode;
}

function FieldShell({ label, hint, error, required, htmlFor, children }: FieldShellProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
        {label}
        {required === true && (
          <span className="text-danger ms-1" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {error !== undefined ? (
        <p className="text-xs text-danger">{error}</p>
      ) : hint !== undefined ? (
        <p className="text-xs text-ink-muted">{hint}</p>
      ) : null}
    </div>
  );
}

type TextInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "id"> & {
  label: string;
  hint?: string;
  error?: string;
  /** Forces the value left-to-right — for phone numbers, ids, and money inside Arabic text. */
  numeric?: boolean;
};

export function TextInput({ label, hint, error, numeric = false, required, ...rest }: TextInputProps) {
  const id = useId();
  return (
    <FieldShell label={label} hint={hint} error={error} required={required} htmlFor={id}>
      <input
        {...rest}
        id={id}
        required={required}
        aria-invalid={error !== undefined || undefined}
        className={cx(CONTROL_BASE, controlTone(error !== undefined), numeric && "[direction:ltr] text-start")}
      />
    </FieldShell>
  );
}

type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className" | "id"> & {
  label: string;
  hint?: string;
  error?: string;
};

export function Textarea({ label, hint, error, required, rows = 4, ...rest }: TextareaProps) {
  const id = useId();
  return (
    <FieldShell label={label} hint={hint} error={error} required={required} htmlFor={id}>
      <textarea
        {...rest}
        id={id}
        rows={rows}
        required={required}
        aria-invalid={error !== undefined || undefined}
        className={cx(CONTROL_BASE, controlTone(error !== undefined), "resize-y leading-relaxed")}
      />
    </FieldShell>
  );
}

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "className" | "id"> & {
  label: string;
  hint?: string;
  error?: string;
  /**
   * `disabled` renders the option greyed and unselectable rather than removing it.
   *
   * Added for the add-doctor picker, where a member of staff who already has a doctor record
   * cannot be linked a second time. Filtering them out would leave an admin wondering where a
   * colleague went; showing them disabled answers that in place, and the native `<option>` element
   * supports it without a custom listbox.
   */
  options: ReadonlyArray<{ value: string; label: string; disabled?: boolean }>;

  placeholder?: string;
};

/**
 * A styled native `<select>`, not a custom listbox.
 *
 * ARCHITECTURE.md §2 names Radix primitives, and Radix's Select is the right answer once a design
 * calls for something native cannot do (rich option rows, async search). It does not yet, and the
 * native control brings correct RTL, correct keyboard behaviour and the platform's own mobile
 * picker for free. Flagged rather than decided permanently — see the gallery notes.
 */
export function Select({ label, hint, error, options, placeholder, required, ...rest }: SelectProps) {
  const id = useId();
  return (
    <FieldShell label={label} hint={hint} error={error} required={required} htmlFor={id}>
      <div className="relative">
        <select
          {...rest}
          id={id}
          required={required}
          aria-invalid={error !== undefined || undefined}
          className={cx(CONTROL_BASE, controlTone(error !== undefined), "pe-9 appearance-none")}
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </select>
        {/*
         * The chevron is a positioned element, not a `background-image`. `background-position` has
         * no logical keyword -- it understands only physical `left`/`right` -- so drawing it as a
         * background meant hardcoding a side, which is correct only while the document direction
         * never changes. `inset-inline-end` (Tailwind `end-*`) flips with the direction on its own,
         * so this needs no `dir` check and keeps the promise made at the top of this file.
         */}
        <svg
          className="pointer-events-none absolute end-[0.85rem] top-1/2 -translate-y-1/2 text-ink-muted"
          width="12"
          height="8"
          viewBox="0 0 12 8"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M1 1.5 6 6.5l5-5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </FieldShell>
  );
}

interface SearchFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "type"> {
  /** Accessible label. Visually hidden — a search field's icon and placeholder carry the meaning. */
  label?: string;
}

export function SearchField({ label = "بحث", placeholder = "ابحث بالاسم أو رقم الهاتف", ...rest }: SearchFieldProps) {
  const id = useId();
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <span className="pointer-events-none absolute start-0 inset-y-0 flex items-center ps-3 text-ink-subtle">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="7" cy="7" r="4.75" stroke="currentColor" strokeWidth="1.5" />
          <path d="m10.6 10.6 3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </span>
      <input
        {...rest}
        id={id}
        type="search"
        placeholder={placeholder}
        className={cx(CONTROL_BASE, controlTone(false), "ps-9")}
      />
    </div>
  );
}
