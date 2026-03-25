export type PrinterPreviewPayload = {
  title: string;
  text: string;
};

type Listener = (payload: PrinterPreviewPayload) => void;

class PrinterPreviewBus {
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  show(payload: PrinterPreviewPayload): void {
    for (const listener of this.listeners) {
      try {
        listener(payload);
      } catch (error) {
        console.warn('PrinterPreviewBus listener error', error);
      }
    }
  }
}

export const printerPreviewBus = new PrinterPreviewBus();
