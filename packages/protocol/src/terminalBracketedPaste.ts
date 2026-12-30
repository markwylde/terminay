export const BRACKETED_PASTE_START = '\x1b[200~';
export const BRACKETED_PASTE_END = '\x1b[201~';
export const BRACKETED_PASTE_INTERRUPTED = 'bracketed_paste_interrupted';

export interface TerminalBracketedPasteChunk {
  readonly id: string;
  readonly phase: 'start' | 'continue' | 'end' | 'cancel';
}
