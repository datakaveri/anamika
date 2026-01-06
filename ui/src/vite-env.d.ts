/// <reference types="vite/client" />

// Global type declarations for test environment
declare var global: {
  fetch?: typeof fetch;
  [key: string]: any;
};
