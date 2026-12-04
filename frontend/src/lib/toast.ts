import { useSyncExternalStore } from "react";

export type Toast = { id: number; message: string; tone: "ok" | "fault" | "info"; action?: { label: string; run: () => void } };

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function toast(message: string, tone: Toast["tone"] = "ok", action?: Toast["action"]) {
  const id = nextId++;
  toasts = [...toasts.slice(-3), { id, message, tone, action }];
  emit();
  setTimeout(() => dismiss(id), action ? 7000 : 4200);
}

export function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

export function useToasts() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => toasts,
  );
}
