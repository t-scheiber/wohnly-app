import { Alert as NativeAlert, Platform, type AlertButton, type AlertOptions } from "react-native";

/**
 * Same API as react-native's Alert, but it also works on web and desktop.
 *
 * react-native-web's Alert.alert does nothing, and the packaged macOS webview
 * doesn't show the browser's own alert() and confirm() either. On those
 * platforms the message goes to AlertHost, which draws it inside the app.
 */
export interface AlertItem {
  id: number;
  title: string;
  message?: string;
  buttons: AlertButton[];
}

let nextId = 1;
let queue: AlertItem[] = [];
const listeners = new Set<() => void>();

function setQueue(next: AlertItem[]) {
  queue = next;
  listeners.forEach((listener) => listener());
}

export function subscribeToAlerts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const currentAlert = (): AlertItem | null => queue[0] ?? null;

export function closeAlert(id: number, button?: AlertButton) {
  if (!queue.some((item) => item.id === id)) return;
  setQueue(queue.filter((item) => item.id !== id));
  button?.onPress?.();
}

export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    if (Platform.OS !== "web") {
      NativeAlert.alert(title, message, buttons, options);
      return;
    }
    setQueue([...queue, { id: nextId++, title, message, buttons: buttons ?? [] }]);
  },
};
