
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";

import { db } from "./firebase";

type ChatData = {
  kind: "rental" | "roommate";
  members: string[];
  initiatorId: string;
  recipientId: string;
  referenceId: string;
  label: string;
  status: "pending" | "active";
};

async function createConversation(
  id: string,
  data: ChatData
) {
  const ref = doc(db, "conversations", id);

  try {
    await setDoc(ref, {
      ...data,
      createdAt: serverTimestamp(),
    });

    return id;
  } catch (error) {
    // Reopen an existing conversation without
    // overwriting its status or conversation history.
    const existing = await getDoc(ref);

    if (
      existing.exists() &&
      existing.data().members.includes(
        data.initiatorId
      )
    ) {
      return id;
    }

    throw error;
  }
}

export async function openRentalChat(
  request: {
    id: string;
    propertyTitle: string;
    tenantId: string;
    landlordId: string;
  },
  uid: string
) {
  const recipientId =
    request.tenantId === uid
      ? request.landlordId
      : request.tenantId;

  return createConversation(
    `rental_${request.id}`,
    {
      kind: "rental",
      members: [uid, recipientId],
      initiatorId: uid,
      recipientId,
      referenceId: request.id,
      label: request.propertyTitle,
      status: "active",
    }
  );
}

export async function openRoommateChat(
  me: {
    uid: string;
    nickname: string;
  },
  other: {
    uid: string;
    nickname: string;
  }
) {
  const members = [
    me.uid,
    other.uid,
  ].sort();

  return createConversation(
    `roommate_${members.join("_")}`,
    {
      kind: "roommate",
      members,
      initiatorId: me.uid,
      recipientId: other.uid,
      referenceId: "",
      label: `${me.nickname} / ${other.nickname}`,
      status: "pending",
    }
  );
}
