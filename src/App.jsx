import "./styles/app.css";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  subscribeToStatus,
  markFed,
  getFeedHistory,
  initializeReminderSchedule,
  clearSnooze
} from "./services/dogService";
import { subscribeToSettings, updateSettings } from "./services/settingsService";
import { subscribeToUser, updateUser } from "./services/userService";
import SettingsPanel from "./components/SettingsPanel";
import {
  listenForMessages,
  refreshNotificationToken
} from "./services/firebase";

function toTimestampMillis(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (value instanceof Date) {
    const timestamp = value.getTime();
    return Number.isFinite(timestamp) ? timestamp : null;
  }
  if (value && typeof value.toMillis === "function") {
    return value.toMillis();
  }
  if (value && typeof value.toDate === "function") {
    return toTimestampMillis(value.toDate());
  }
  if (typeof value === "string") {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? timestamp : null;
  }
  return null;
}

export default function App() {
  const [status, setStatus] = useState(null);
  const [settings, setSettings] = useState(null);
  const [user, setUser] = useState(null);
  const [history, setHistory] = useState([]);
  const [notificationError, setNotificationError] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const initializedTimeZone = useRef(false);
  const [snoozeClockTick, setSnoozeClockTick] = useState(0);
  const snoozedUntil = toTimestampMillis(status?.snoozedUntil);

  const loadHistory = useCallback(async () => {
    setHistory(await getFeedHistory());
  }, []);

  useEffect(() => {
    const unsubStatus = subscribeToStatus(setStatus);
    const unsubSettings = subscribeToSettings(setSettings);
    const unsubUser = subscribeToUser(setUser);

    getFeedHistory()
      .then((feedHistory) => setHistory(feedHistory))
      .catch((error) => {
        console.error("Failed to load feed history:", error);
        setNotificationError("Feed history could not be loaded.");
      });

    return () => {
      unsubStatus();
      unsubSettings();
      unsubUser();
    };
  }, [loadHistory]);

  useEffect(() => {
    if (!settings || settings.reminderTimeZone || initializedTimeZone.current) {
      return;
    }

    initializedTimeZone.current = true;
    const reminderTimeZone =
      Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York";
    updateSettings({ reminderTimeZone }).catch((error) => {
      initializedTimeZone.current = false;
      console.error("Failed to initialize the reminder time zone:", error);
      setNotificationError(
        "Reminder time zone could not be saved. Save Settings to retry."
      );
    });
  }, [settings]);

  useEffect(() => {
    if (snoozedUntil === null) {
      return undefined;
    }

    const remaining = snoozedUntil - Date.now();
    if (remaining <= 0) {
      return undefined;
    }

    const timeoutId = window.setTimeout(
      () => setSnoozeClockTick((tick) => tick + 1),
      Math.min(remaining, 2_147_483_647)
    );

    return () => window.clearTimeout(timeoutId);
  }, [snoozeClockTick, snoozedUntil]);

  useEffect(() => {
    if (!status || status.reminderScheduleBootstrapAt) {
      return;
    }

    initializeReminderSchedule(status).catch((error) => {
      console.error("Failed to initialize the reminder schedule:", error);
      setNotificationError(
        "Reminder scheduling could not be initialized. Check the app connection and reload."
      );
    });
  }, [status]);

  useEffect(() => {
    let cancelled = false;

    if (
      !user?.notificationsEnabled ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    ) {
      return undefined;
    }

    refreshNotificationToken()
      .then(async (token) => {
        if (!cancelled && token && token !== user.token) {
          await updateUser({ token });
        }
      })
      .catch((error) => {
        console.error("Failed to refresh the FCM token:", error);
        if (!cancelled) {
          setNotificationError(
            "Push notifications could not be registered on this device. Check notification and browser settings."
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user?.notificationsEnabled, user?.token]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe;

    listenForMessages((payload) => {
      alert(
        `${payload.notification?.title || "Dog Feeder"}\n${
          payload.notification?.body || ""
        }`
      );
    })
      .then((stopListening) => {
        if (cancelled) {
          stopListening();
        } else {
          unsubscribe = stopListening;
        }
      })
      .catch((error) => {
        console.error("Failed to initialize foreground notifications:", error);
        if (!cancelled) {
          setNotificationError(
            "Foreground notifications are unavailable in this browser."
          );
        }
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);

  const handleFed = async () => {
    await markFed(user.name);
    await loadHistory();
  };

  const handleCancelSnooze = async () => {
    try {
      await clearSnooze();
    } catch (error) {
      console.error("Failed to cancel snooze:", error);
      setNotificationError("Snooze could not be cancelled. Please try again.");
    }
  };

  if (!status || !settings || !user) {
    return <div>Loading...</div>;
  }

  const currentDate = new Date();
  const feedTimeZone = settings.reminderTimeZone || "America/New_York";
  const feedDateFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: feedTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const alreadyFedToday =
    status.lastFedAt &&
    feedDateFormatter.format(new Date(status.lastFedAt)) ===
      feedDateFormatter.format(currentDate);
  const snoozeIsActive =
    Number.isFinite(snoozedUntil) && currentDate.getTime() < snoozedUntil;

  return (
    <div className="app">
      <SettingsPanel
        open={settingsOpen}
        onOpen={() => setSettingsOpen(true)}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        snoozeIsActive={snoozeIsActive}
        status={status}
        user={user}
      />
      {notificationError && (
        <p role="alert">{notificationError}</p>
      )}
      <div className="card">
        <h1>🐶 Dog Feeder</h1>
        <div className="status">
          <p>
            <strong>Last Fed:</strong><br />
            {status.lastFedAt
              ? new Date(status.lastFedAt).toLocaleString()
              : "Not yet"}
          </p>
          <p>
            <strong>Fed By:</strong><br />
            {status.fedBy || "Nobody yet"}
          </p>

          {snoozeIsActive && (
            <p>
              <strong>Snoozed Until:</strong><br />
              {new Date(snoozedUntil).toLocaleString()}
            </p>
          )}
        </div>

        <button
          className="feed-button"
          onClick={handleFed}
          disabled={alreadyFedToday}
        >
          {alreadyFedToday
            ? "✅ Already Fed"
            : "🍖 I Fed The Dog"}
        </button>
        <button
          className="secondary-button"
          onClick={() => setSettingsOpen(true)}
        >
          😴 Set Snooze Time
        </button>
        {snoozeIsActive && (
          <button
            className="secondary-button cancel-snooze-button"
            onClick={handleCancelSnooze}
          >
            Cancel Snooze
          </button>
        )}
      </div>

      <div className="card">
        <h2>📜 Feed History</h2>
        <table>
          <thead>
            <tr>
              <th>Fed By</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td>{h.fedBy}</td>
                <td>{new Date(h.fedAt).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}