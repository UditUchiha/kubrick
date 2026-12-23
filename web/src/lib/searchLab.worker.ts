import { traceSearch, type BrowserSearchMethod } from './searchLab';

self.onmessage = (event: MessageEvent<{ moves: string[]; method: BrowserSearchMethod }>) => {
  self.postMessage(traceSearch(event.data.moves, event.data.method));
};
