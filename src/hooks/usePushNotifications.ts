import {useCallback, useEffect, useState} from 'react';

export interface AppAlert {
  id: string;
  title: string;
  body: string;
  timestamp: number;
}

export function usePushNotifications() {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [permission, setPermission] = useState<NotificationPermission>(
    supported ? Notification.permission : 'denied'
  );
  const [alerts, setAlerts] = useState<AppAlert[]>([]);

  useEffect(() => {
    if (supported) {
      setPermission(Notification.permission);
    }
  }, [supported]);

  const requestPermission = useCallback(async () => {
    if (!supported) return 'denied' as NotificationPermission;
    const result = await Notification.requestPermission();
    setPermission(result);
    return result;
  }, [supported]);

  const notify = useCallback(
    async (title: string, body: string) => {
      const id = `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setAlerts((prev) => [{id, title, body, timestamp: Date.now()}, ...prev].slice(0, 6));

      if (supported && Notification.permission === 'granted') {
        try {
          if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) {
              await reg.showNotification(title, {
                body,
                icon: '/pwa-192x192.png',
                badge: '/pwa-192x192.png',
              });
              return;
            }
          }
          new Notification(title, {body, icon: '/pwa-192x192.png'});
        } catch {
          // Notification toast still shown in-app
        }
      }
    },
    [supported]
  );

  const dismissAlert = useCallback((id: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  return {
    supported,
    permission,
    alerts,
    requestPermission,
    notify,
    dismissAlert,
  };
}
