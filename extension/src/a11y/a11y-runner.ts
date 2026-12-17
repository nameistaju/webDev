import axe from 'axe-core';

export interface WisAxeRunner {
  readonly version: string;
  run(context: axe.ElementContext, options?: axe.RunOptions): Promise<axe.AxeResults>;
}

declare global {
  var __wisAxeRunner: WisAxeRunner | undefined;
}

globalThis.__wisAxeRunner = {
  version: axe.version,
  run(context, options) {
    return options ? axe.run(context, options) : axe.run(context);
  },
};
