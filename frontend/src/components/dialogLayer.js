const dialogs = [];
const listeners = new Set();

export function registerDialog(dialog) {
  dialogs.push(dialog);
  listeners.forEach(listener => listener());
  return () => {
    dialogs.splice(dialogs.indexOf(dialog), 1);
    listeners.forEach(listener => listener());
  };
}

export function subscribeDialog(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getActiveDialog() {
  return dialogs.at(-1) ?? null;
}
