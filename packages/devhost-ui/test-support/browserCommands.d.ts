import "@alexgorbatchev/bun-browser-test/commands";

declare module "@alexgorbatchev/bun-browser-test/commands" {
  interface IBrowserCommands {
    wheel: (selector: string, deltaX: number, deltaY: number) => Promise<void>;
  }
}
