/// <reference types="vite/client" />

// Global type declarations for test environment
declare var global: {
  fetch?: typeof fetch;
  [key: string]: any;
};

// Type declaration for Vite worker imports
declare module '*?worker' {
  const WorkerConstructor: {
    new (): Worker;
  };
  export default WorkerConstructor;
}
