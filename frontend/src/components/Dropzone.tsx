import { useMutation } from "@tanstack/react-query";
import { CircleAlert, FileUp } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef, useState, type DragEvent } from "react";

import { ApiError } from "../lib/api";
import { fileSize } from "../lib/format";
import { toast } from "../lib/toast";

const MAX_MB = 50;

/** One file at a time: drop or choose, real upload progress, then a "reading" state while the server works. */
export function Dropzone<T>({ send, onDone, title, hint, accept, readingText, label = "Choose a file to upload, or drop it here" }: {
  send: (file: File, onProgress: (share: number) => void) => Promise<T>;
  onDone: (result: T) => void;
  title: string;
  hint: string;
  accept: string;
  readingText: string;
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string>();
  const mutation = useMutation({
    mutationFn: (f: File) => send(f, setProgress),
    onSuccess: onDone,
    onError: (e) => setError(e instanceof ApiError ? e.message : "The upload failed."),
  });

  const pick = (f: File | undefined) => {
    if (!f) return;
    setError(undefined);
    setProgress(0);
    if (f.size > MAX_MB * 1024 * 1024) return setError(`The file is larger than ${MAX_MB} MB.`);
    if (f.size === 0) return setError("The file is empty.");
    setFile(f);
    mutation.mutate(f);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length > 1) toast("One file at a time: the first one is being uploaded.", "info");
    pick(e.dataTransfer.files[0]);
  };

  const busy = mutation.isPending;
  return (
    <div>
      <motion.button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        animate={{ scale: over ? 1.01 : 1 }}
        transition={{ type: "spring", duration: 0.3, bounce: 0.2 }}
        className={`dropzone relative flex w-full flex-col items-center justify-center overflow-hidden rounded-[22px] px-6 py-12 text-center transition-colors ${over ? "dropzone-active bg-accent/[0.06]" : "bg-surface hover:bg-surface-2/50"} disabled:cursor-progress`}
        aria-label={label}
      >
        <AnimatePresence mode="wait">
          {busy && file ? (
            <motion.div key="busy" className="w-full max-w-[460px]" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <p className="flex items-center justify-center gap-2 text-[15px] font-medium"><FileUp size={18} className="text-accent" aria-hidden /> {file.name}</p>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2">
                <motion.div className={`h-full rounded-full bg-accent ${progress >= 1 ? "skeleton-bar" : ""}`} animate={{ width: `${Math.max(4, progress * 100)}%` }} transition={{ duration: 0.2 }} />
              </div>
              <p className="mt-2.5 text-[13px] text-muted">
                {progress < 1 ? `Uploading ${Math.round(progress * 100)}% of ${fileSize(file.size)}` : readingText}
              </p>
            </motion.div>
          ) : (
            <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col items-center">
              <motion.span animate={{ y: over ? -6 : 0 }} className="flex size-14 items-center justify-center rounded-[16px] bg-accent text-accent-ink">
                <FileUp size={26} strokeWidth={1.8} aria-hidden />
              </motion.span>
              <span className="mt-4 text-[17px] font-semibold" style={{ fontStretch: "108%" }}>{over ? "Drop to upload" : title}</span>
              <span className="mt-1.5 text-[13.5px] text-muted">{hint}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.button>
      <input ref={input} type="file" className="sr-only" tabIndex={-1} accept={accept}
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      <AnimatePresence>
        {error && (
          <motion.p role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
            className="mt-3 flex items-start gap-2 rounded-[12px] bg-fault-soft px-3.5 py-3 text-[14px] text-fault">
            <CircleAlert size={17} className="mt-px shrink-0" aria-hidden /> {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
