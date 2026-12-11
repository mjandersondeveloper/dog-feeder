import {
  doc,
  updateDoc,
  deleteField,
  onSnapshot,
  collection,
  addDoc,
  query,
  orderBy,
  limit,
  getDocs
} from "firebase/firestore";

import { db } from "./firebase";

const statusRef = doc(db, "dog", "status");

export const subscribeToStatus = (cb) => {
  return onSnapshot(statusRef, (snap) => {
    cb(snap.data());
  });
};

export const markFed = async (userName) => {
  const now = Date.now();

  await updateDoc(statusRef, {
    lastFedAt: now,
    fedBy: userName
  });

  await addDoc(collection(db, "dogFeedHistory"), {
    fedBy: userName,
    fedAt: now
  });
};

export const setSnooze = async (timestamp) => {
  await updateDoc(statusRef, {
    snoozedUntil: timestamp
  });
};

export const clearSnooze = async () => {
  await updateDoc(statusRef, {
    snoozedUntil: deleteField()
  });
};

export const initializeReminderSchedule = async (status) => {
  if (status.reminderScheduleBootstrapAt) {
    return;
  }

  await updateDoc(statusRef, {
    reminderScheduleBootstrapAt: Date.now()
  });
};

export const getFeedHistory = async () => {
  const q = query(
    collection(db, "dogFeedHistory"),
    orderBy("fedAt", "desc"),
    limit(10)
  );

  const snap = await getDocs(q);

  return snap.docs.map((d) => ({
    id: d.id,
    ...d.data()
  }));
};
