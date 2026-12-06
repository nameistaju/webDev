/// <reference types="vite/client" />

declare const __TEST__: boolean;

declare module '*?inline' {
  const css: string;
  export default css;
}
