import { forwardRef, useImperativeHandle, useRef } from "react";
import { PromptInput, type PromptInputProps } from "@/components/ui/ai-chat-input";

export interface BoundPromptInputHandle {
  focus: () => void;
}

type Props = PromptInputProps & { disabled?: boolean };

export const BoundPromptInput = forwardRef<BoundPromptInputHandle, Props>(function BoundPromptInput(
  { disabled, onChange, onSubmit, ...props },
  ref,
) {
  const input = useRef<HTMLDivElement>(null);
  const suppressClear = useRef(false);
  useImperativeHandle(ref, () => ({
    focus() {
      input.current?.querySelector<HTMLButtonElement>('button[aria-label="Open prompt input"]')?.click();
      input.current?.querySelector("textarea")?.focus();
    },
  }), []);

  return (
    <div inert={disabled} onKeyDownCapture={(event) => {
      if (event.key === "Enter" && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.stopPropagation();
    }}>
      <PromptInput
        {...props}
        ref={input}
        onSubmit={(value, meta) => {
          // The reference clears immediately. A controlled draft is cleared by its sender.
          suppressClear.current = true;
          queueMicrotask(() => { suppressClear.current = false; });
          return disabled ? false : onSubmit?.(value, meta);
        }}
        onChange={(value) => { if (value || !suppressClear.current) onChange?.(value); }}
      />
    </div>
  );
});
