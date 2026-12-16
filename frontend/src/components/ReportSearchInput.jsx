import { useLayoutEffect, useRef } from "react";
import "./ReportSearchInput.css";

export default function ReportSearchInput({ value, onSearch, ...props }) {
  const field = useRef(null);
  const composing = useRef(false);

  // Let the keyboard own the draft and caret. Sync external changes such as Reset filters.
  useLayoutEffect(() => {
    if (!composing.current && field.current.value !== value) field.current.value = value;
  }, [value]);

  return (
    <input
      ref={field}
      data-report-search=""
      type="text"
      inputMode="search"
      enterKeyHint="search"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      defaultValue={value}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={event => {
        composing.current = false;
        onSearch(event.currentTarget.value);
      }}
      onInput={event => {
        if (!composing.current && !event.nativeEvent.isComposing) onSearch(event.currentTarget.value);
      }}
      {...props}
    />
  );
}
