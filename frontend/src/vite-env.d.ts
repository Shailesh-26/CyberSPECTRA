/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Full API address, only needed when the website and API live on different domains (deployment). */
  readonly VITE_API_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
