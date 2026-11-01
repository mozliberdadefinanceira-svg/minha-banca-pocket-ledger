/**
 * Web Push Notification client helper for Minha Banca.
 * Handles permission request, VAPID key decoding, and server subscription registration.
 */

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/\-/g, "+").replace(/_/g, "/");

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function setupPushNotifications(uid: string): Promise<boolean> {
  if (!uid) return false;

  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    console.warn("[Push] Service Workers or Push Notifications are not supported in this browser.");
    return false;
  }

  try {
    // Request permission from user
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      console.log("[Push] Notification permission was not granted:", permission);
      return false;
    }

    // Wait for the service worker registration to be ready
    const reg = await navigator.serviceWorker.ready;

    // Fetch public VAPID key from our Express backend
    const configRes = await fetch("/api/push-config");
    if (!configRes.ok) {
      throw new Error(`Failed to fetch VAPID config: ${configRes.statusText}`);
    }
    const { publicKey } = (await configRes.json()) as any;

    if (!publicKey) {
      throw new Error("No public VAPID key returned from server push config.");
    }

    // Subscribe user with VAPID key
    const subscribeOptions = {
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
    };

    const subscription = await reg.pushManager.subscribe(subscribeOptions);

    // Register subscription on backend under user UID
    const registerRes = await fetch("/api/subscribe", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        uid,
        subscription,
      }),
    });

    if (!registerRes.ok) {
      throw new Error(`Failed to register subscription on server: ${registerRes.statusText}`);
    }

    console.log("[Push] Push subscription successfully registered on the backend.");
    return true;
  } catch (error) {
    console.error("[Push] Error setting up push notifications:", error);
    return false;
  }
}
