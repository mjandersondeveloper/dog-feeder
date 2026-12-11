import { useEffect, useState } from "react";
import { updateSettings } from "../services/settingsService";
import { updateUser } from "../services/userService";
import { requestNotificationPermission } from "../services/firebase";
import { clearSnooze, setSnooze } from "../services/dogService";

function toMillis(value) {
  if (typeof value === "number") {
    return value;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  if (value && typeof value.toMillis === "function") {
    return value.toMillis();
  }
  if (value && typeof value.toDate === "function") {
    return value.toDate().getTime();
  }
  return null;
}

function toLocalDateTimeInput(value) {
  const timestamp = toMillis(value);
  if (timestamp === null) {
    return "";
  }

  const date = new Date(timestamp);
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

export default function SettingsPanel({
  open,
  onOpen,
  onClose,
  settings,
  user,
  status,
  snoozeIsActive
}) {
  return (
    <>
      <button className="settings-button" onClick={onOpen} type="button">
        ⚙️ Settings
      </button>
      {open && settings && user && (
        <SettingsDialog
          onClose={onClose}
          settings={settings}
          snoozeIsActive={snoozeIsActive}
          status={status}
          user={user}
        />
      )}
    </>
  );
}

function SettingsDialog({ onClose, settings, user, status, snoozeIsActive }) {
  const [draftSettings, setDraftSettings] = useState(() => ({ ...settings }));
  const [draftUser, setDraftUser] = useState(() => ({ ...user }));
  const [snoozeUntil, setSnoozeUntil] = useState(() =>
    toMillis(status?.snoozedUntil) > Date.now()
      ? toLocalDateTimeInput(status.snoozedUntil)
      : ""
  );
  const [notificationMessage, setNotificationMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !saving) {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  const closeWithoutSaving = () => {
    if (!saving) {
      onClose();
    }
  };

  const save = async (event) => {
    event.preventDefault();
    setNotificationMessage("");

    const snoozeTimestamp = snoozeUntil
      ? new Date(snoozeUntil).getTime()
      : null;
    if (
      snoozeTimestamp !== null &&
      (!Number.isFinite(snoozeTimestamp) || snoozeTimestamp <= Date.now())
    ) {
      setNotificationMessage("Choose a snooze date and time in the future.");
      return;
    }

    setSaving(true);
    try {
      await updateSettings({
        reminderHour: draftSettings.reminderHour,
        reminderMinute: draftSettings.reminderMinute,
        reminderTimeZone:
          Intl.DateTimeFormat().resolvedOptions().timeZone ||
          "America/New_York"
      });

      await updateUser({
        name: draftUser.name,
        notificationsEnabled: draftUser.notificationsEnabled
      });

      if (snoozeTimestamp !== null) {
        await setSnooze(snoozeTimestamp);
      } else if (status?.snoozedUntil) {
        await clearSnooze();
      }

      onClose();
    } catch (error) {
      console.error("Failed to save settings:", error);
      setNotificationMessage("Settings could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const cancelSnooze = async () => {
    setNotificationMessage("");
    try {
      await clearSnooze();
      setSnoozeUntil("");
      setNotificationMessage("Snooze cancelled.");
    } catch (error) {
      console.error("Failed to cancel snooze:", error);
      setNotificationMessage("Snooze could not be cancelled. Please try again.");
    }
  };

  const enableNotifications = async () => {
    setNotificationMessage("");
    try {
      const token = await requestNotificationPermission();
      await updateUser({ token, notificationsEnabled: true });
      setDraftUser({ ...draftUser, token, notificationsEnabled: true });
      setNotificationMessage("Notifications are enabled on this device.");
    } catch (error) {
      console.error("Failed to enable notifications:", error);
      setNotificationMessage(error.message);
    }
  };

  const needsNotificationRegistration =
    draftUser.notificationsEnabled &&
    (
      !draftUser.token ||
      (
        typeof Notification !== "undefined" &&
        Notification.permission !== "granted"
      )
    );
  const reminderTimeZone =
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    "your device's time zone";

  return (
    <div
      className="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          closeWithoutSaving();
        }
      }}
    >
      <form
        aria-labelledby="settings-title"
        aria-modal="true"
        className="modal"
        onClick={(event) => event.stopPropagation()}
        onSubmit={save}
        role="dialog"
      >
        <div className="modal-header">
          <h2 id="settings-title">Settings</h2>
          <button
            aria-label="Close settings without saving"
            className="modal-close-button"
            disabled={saving}
            onClick={closeWithoutSaving}
            type="button"
          >
            ×
          </button>
        </div>

        <label htmlFor="settings-name">Name</label>
        <input
          id="settings-name"
          value={draftUser.name}
          onChange={(event) =>
            setDraftUser({ ...draftUser, name: event.target.value })
          }
        />

        <label htmlFor="settings-reminder-time">Reminder Time</label>
        <input
          id="settings-reminder-time"
          type="time"
          value={`${String(draftSettings.reminderHour).padStart(2, "0")}:${String(draftSettings.reminderMinute).padStart(2, "0")}`}
          onChange={(event) => {
            if (!event.target.value) {
              return;
            }
            const [hour, minute] = event.target.value.split(":");
            setDraftSettings({
              ...draftSettings,
              reminderHour: Number(hour),
              reminderMinute: Number(minute)
            });
          }}
        />
        <p className="field-hint">
          Reminder times use this device's time zone: {reminderTimeZone}.
        </p>

        <label className="checkbox-row" htmlFor="settings-notifications">
          <input
            id="settings-notifications"
            type="checkbox"
            checked={draftUser.notificationsEnabled}
            onChange={(event) =>
              setDraftUser({
                ...draftUser,
                notificationsEnabled: event.target.checked
              })
            }
          />
          Notifications enabled on this device
        </label>
        {needsNotificationRegistration && (
          <button
            className="secondary-button"
            onClick={enableNotifications}
            type="button"
          >
            Enable Notifications on This Device
          </button>
        )}

        <label htmlFor="settings-snooze-until">Snooze Until</label>
        <input
          id="settings-snooze-until"
          type="datetime-local"
          value={snoozeUntil}
          onChange={(event) => setSnoozeUntil(event.target.value)}
        />
        <p className="field-hint">
          Choose the date and time reminders should resume. Leave blank to
          cancel an active snooze.
        </p>
        {snoozeIsActive && (
          <button
            className="secondary-button cancel-snooze-action"
            onClick={cancelSnooze}
            type="button"
          >
            Cancel Active Snooze
          </button>
        )}

        {notificationMessage && (
          <p aria-live="polite" className="form-message" role="status">
            {notificationMessage}
          </p>
        )}

        <div className="modal-actions">
          <button
            className="modal-cancel-button"
            disabled={saving}
            onClick={closeWithoutSaving}
            type="button"
          >
            Cancel
          </button>
          <button
            className="modal-save-button"
            disabled={saving}
            type="submit"
          >
            {saving ? "Saving…" : "Save Changes"}
          </button>
        </div>
      </form>
    </div>
  );
}
