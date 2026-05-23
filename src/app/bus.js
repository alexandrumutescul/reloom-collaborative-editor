export function createBus() {
  const listeners = new Map();

  return {
    subscribe(eventName, listener) {
      if (!listeners.has(eventName)) {
        listeners.set(eventName, new Set());
      }

      const eventListeners = listeners.get(eventName);
      eventListeners.add(listener);

      return () => {
        eventListeners.delete(listener);
        if (eventListeners.size === 0) {
          listeners.delete(eventName);
        }
      };
    },
    publish(eventName, payload) {
      const eventListeners = listeners.get(eventName);
      if (!eventListeners) {
        return;
      }

      for (const listener of eventListeners) {
        listener(payload);
      }
    },
  };
}
