
"use client";

import { useEffect, useState, type FormEvent } from "react";

import {
  collection,
  addDoc,
  doc,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  limit,
  serverTimestamp,
} from "firebase/firestore";

import {
  House,
  MapPin,
  Search,
  PlusCircle,
  ClipboardList,
} from "lucide-react";

import { db } from "../lib/firebase";
import { openRentalChat } from "../lib/chat";

import {
  PropertyPhotoPicker,
  PropertyGallery,
  PropertyPhotoManager,
  uploadPropertyPhoto,
  type PhotoSlots,
} from "./PropertyPhotos";

type Profile = {
  uid: string;
  role: "tenant" | "landlord";
};

type Property = {
  id: string;
  title: string;
  district: string;
  area: string;
  type: string;
  rent: number;
  description: string;
  ownerId: string;
  available: boolean;
  moderationBlocked?: boolean;
  photoSlots?: PhotoSlots;
};

type RentalRequest = {
  id: string;
  propertyId: string;
  propertyTitle: string;
  tenantId: string;
  landlordId: string;
  status: "pending" | "accepted" | "rejected";
};

export const districts = [
  "Bagerhat", "Bandarban", "Barguna", "Barishal",
  "Bhola", "Bogura", "Brahmanbaria", "Chandpur",
  "Chapainawabganj", "Chattogram", "Chuadanga",
  "Cox's Bazar", "Cumilla", "Dhaka", "Dinajpur",
  "Faridpur", "Feni", "Gaibandha", "Gazipur",
  "Gopalganj", "Habiganj", "Jamalpur", "Jashore",
  "Jhalakathi", "Jhenaidah", "Joypurhat",
  "Khagrachhari", "Khulna", "Kishoreganj",
  "Kurigram", "Kushtia", "Lakshmipur",
  "Lalmonirhat", "Madaripur", "Magura",
  "Manikganj", "Meherpur", "Moulvibazar",
  "Munshiganj", "Mymensingh", "Naogaon",
  "Narail", "Narayanganj", "Narsingdi", "Natore",
  "Netrokona", "Nilphamari", "Noakhali",
  "Pabna", "Panchagarh", "Patuakhali",
  "Pirojpur", "Rajbari", "Rajshahi", "Rangamati",
  "Rangpur", "Satkhira", "Shariatpur",
  "Sherpur", "Sirajganj", "Sunamganj",
  "Sylhet", "Tangail", "Thakurgaon",
];

const fieldClass =
  "mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3";

export default function PropertyMarketplace({
  profile,
  onChat,
}: {
  profile: Profile;
  onChat: (id: string) => void;
}) {
  const landlord = profile.role === "landlord";

  const [properties, setProperties] =
    useState<Property[]>([]);

  const [requests, setRequests] =
    useState<RentalRequest[]>([]);

  const [loading, setLoading] = useState(true);

  const [requestsLoading, setRequestsLoading] =
    useState(true);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const [propertyError, setPropertyError] =
    useState("");

  const [requestError, setRequestError] =
    useState("");

  const [showForm, setShowForm] = useState(false);

  const [title, setTitle] = useState("");
  const [district, setDistrict] = useState("Dhaka");
  const [area, setArea] = useState("");
  const [type, setType] = useState("Flat");
  const [rent, setRent] = useState("");
  const [description, setDescription] = useState("");

  const [photoFiles, setPhotoFiles] =
    useState<File[]>([]);

  const [search, setSearch] = useState("");
  const [filterDistrict, setFilterDistrict] = useState("");
  const [maxRent, setMaxRent] = useState("");

  // =====================================
  // LOAD PROPERTIES
  // =====================================

  useEffect(() => {
    const propertyQuery = query(
      collection(db, "properties"),
      landlord
        ? where("ownerId", "==", profile.uid)
        : where("available", "==", true),
      limit(100)
    );

    return onSnapshot(
      propertyQuery,
      (snapshot) => {
        setProperties(
          snapshot.docs.map((item) => ({
            ...item.data(),
            id: item.id,
          })) as Property[]
        );

        setPropertyError("");
        setLoading(false);
      },
      () => {
        setPropertyError("Unable to load properties.");
        setLoading(false);
      }
    );
  }, [profile.uid, landlord]);

  // =====================================
  // LOAD RENTAL REQUESTS
  // =====================================

  useEffect(() => {
    const requestQuery = query(
      collection(db, "rentalRequests"),
      where(
        landlord ? "landlordId" : "tenantId",
        "==",
        profile.uid
      ),
      limit(100)
    );

    return onSnapshot(
      requestQuery,
      (snapshot) => {
        setRequests(
          snapshot.docs.map((item) => ({
            ...item.data(),
            id: item.id,
          })) as RentalRequest[]
        );

        setRequestError("");
        setRequestsLoading(false);
      },
      () => {
        setRequestError("Unable to load rental requests.");
        setRequestsLoading(false);
      }
    );
  }, [profile.uid, landlord]);

  // =====================================
  // CREATE PROPERTY WITH PHOTOGRAPHS
  // =====================================

  async function postProperty(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (busy || !landlord) return;

    setMessage("");

    const amount = Number(rent);

    if (
      !Number.isInteger(amount) ||
      amount <= 0 ||
      amount > 1000000 ||
      title.trim().length < 3 ||
      title.trim().length > 100 ||
      area.trim().length < 2 ||
      area.trim().length > 100 ||
      description.trim().length > 2000
    ) {
      setMessage("Please enter valid property details.");
      return;
    }

    if (photoFiles.length > 5) {
      setMessage("Maximum five photographs are allowed.");
      return;
    }

    for (const file of photoFiles) {
      if (
        !["image/jpeg", "image/png", "image/webp"]
          .includes(file.type) ||
        file.size === 0 ||
        file.size > 2 * 1024 * 1024
      ) {
        setMessage(
          "Use JPG, PNG or WebP photographs up to 2 MB each."
        );
        return;
      }
    }

    setBusy(true);

    let createdId = "";
    let uploadedCount = 0;

    const selectedPhotos = [...photoFiles];

    try {
      // Create an unavailable listing while photos upload.

      const propertyRef = await addDoc(
        collection(db, "properties"),
        {
          title: title.trim(),
          district,
          area: area.trim(),
          type,
          rent: amount,
          description: description.trim(),
          ownerId: profile.uid,

          available: selectedPhotos.length === 0,

          createdAt: serverTimestamp(),
        }
      );

      createdId = propertyRef.id;

      // Clear the form after the listing has been created.

      setTitle("");
      setArea("");
      setRent("");
      setDescription("");
      setPhotoFiles([]);
      setShowForm(false);

      // Upload photos individually.

      for (
        let i = 0;
        i < selectedPhotos.length;
        i++
      ) {
        setMessage(
          `Uploading photograph ${i + 1} of ${selectedPhotos.length}...`
        );

        await uploadPropertyPhoto(
          propertyRef.id,
          String(i),
          selectedPhotos[i]
        );

        uploadedCount++;
      }

      // Publish after every selected photograph is saved.

      if (selectedPhotos.length > 0) {
        await updateDoc(propertyRef, {
          available: true,
        });
      }

      setMessage(
        selectedPhotos.length > 0
          ? `Property published successfully with ${uploadedCount} photograph(s).`
          : "Your property has been published."
      );

    } catch (error) {
      const reason =
        error instanceof Error
          ? error.message
          : "Unknown error.";

      if (createdId) {
        setMessage(
          `Your property record was created. ${uploadedCount} of ${selectedPhotos.length} photo(s) confirmed uploaded. ${reason} Check the listing below. If unavailable, use Manage photos to complete the upload, then select Make available.`
        );
      } else {
        setMessage(
          "Unable to create the property. Check your connection and permissions."
        );
      }

    } finally {
      setBusy(false);
    }
  }

  // =====================================
  // SEND RENTAL REQUEST
  // =====================================

  async function sendRequest(property: Property) {
    if (
      busy ||
      landlord ||
      !property.available ||
      property.moderationBlocked
    ) {
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      await setDoc(
        doc(
          db,
          "rentalRequests",
          `${property.id}_${profile.uid}`
        ),
        {
          propertyId: property.id,
          propertyTitle: property.title,
          tenantId: profile.uid,
          landlordId: property.ownerId,
          status: "pending",
          createdAt: serverTimestamp(),
        }
      );

      setMessage("Rental request sent successfully.");

    } catch {
      setMessage(
        "Unable to send the request. It may already exist or the property may be unavailable."
      );
    } finally {
      setBusy(false);
    }
  }

  // =====================================
  // OPEN RENTAL CONVERSATION
  // =====================================

  async function startRentalConversation(
    request: RentalRequest
  ) {
    if (busy) return;

    setBusy(true);
    setMessage("");

    try {
      const id = await openRentalChat(
        request,
        profile.uid
      );

      onChat(id);

    } catch {
      setMessage(
        "Unable to open conversation. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  // =====================================
  // ACCEPT OR REJECT RENTAL REQUEST
  // =====================================

  async function respondToRequest(
    id: string,
    status: "accepted" | "rejected"
  ) {
    if (busy || !landlord) return;

    setBusy(true);
    setMessage("");

    try {
      await updateDoc(
        doc(db, "rentalRequests", id),
        { status }
      );

      setMessage(`Rental request ${status}.`);

    } catch {
      setMessage("Unable to update the request.");
    } finally {
      setBusy(false);
    }
  }

  // =====================================
  // PROPERTY AVAILABILITY
  // =====================================

  async function toggleAvailability(
    property: Property
  ) {
    if (busy || !landlord) return;

    if (property.moderationBlocked) {
      setMessage(
        "This property is blocked by an administrator."
      );
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      await updateDoc(
        doc(db, "properties", property.id),
        {
          available: !property.available,
        }
      );

      setMessage("Property availability updated.");

    } catch {
      setMessage("Unable to update the property.");
    } finally {
      setBusy(false);
    }
  }

  // =====================================
  // PROPERTY SEARCH FILTERS
  // =====================================

  const hasFilters = Boolean(search.trim() || filterDistrict || maxRent);
  const invalidRent = Boolean(maxRent) && (!Number.isFinite(Number(maxRent)) || Number(maxRent) < 0);
  const filtered = properties.filter((property) => {
    const text =
      `${property.title} ${property.area} ${property.district} ${property.type}`
        .toLowerCase();

    return (
      (landlord || !property.moderationBlocked) &&
      text.includes(search.trim().toLowerCase()) &&
      (!filterDistrict ||
        property.district === filterDistrict) &&
      (!maxRent ||
        property.rent <= Number(maxRent))
    );
  });

  // =====================================
  // MARKETPLACE INTERFACE
  // =====================================

  return (
    <section className="min-w-0 space-y-8">

      {/* Marketplace heading */}

      <div className="flex flex-wrap items-center justify-between gap-4">

        <div>
          <h2 className="text-3xl font-bold">
            {landlord
              ? "My properties"
              : "Find your next home"}
          </h2>

          <p className="mt-2 opacity-75">
            {landlord
              ? "Manage your rental properties and photographs."
              : "Explore rental properties across Bangladesh."}
          </p>
        </div>

        {landlord && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setShowForm(!showForm)}
            className="flex items-center gap-2 rounded-xl bg-[#32664a] px-5 py-3 text-white disabled:opacity-50"
          >
            <PlusCircle size={19} />

            {showForm
              ? "Close form"
              : "Post a property"}
          </button>
        )}

      </div>

      {/* Status message */}

      {message && (
        <p
          role="status"
          className="break-words rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
        >
          {message}
        </p>
      )}

      {/* New property posting form */}

      {landlord && showForm && (
        <form
          onSubmit={postProperty}
          className="rs-feature-card space-y-4"
        >

          <fieldset
            disabled={busy}
            className="min-w-0 space-y-4"
          >

            <h3 className="text-xl font-bold">
              New property
            </h3>

            <label className="block">
              Property title

              <input
                value={title}
                onChange={(e) =>
                  setTitle(e.target.value)
                }
                placeholder="e.g. Two-bedroom flat"
                minLength={3}
                maxLength={100}
                required
              />
            </label>

            <div className="grid gap-4 md:grid-cols-2">

              <label>
                District

                <select
                  className={fieldClass}
                  value={district}
                  onChange={(e) =>
                    setDistrict(e.target.value)
                  }
                >
                  {districts.map((item) => (
                    <option key={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Area

                <input
                  value={area}
                  onChange={(e) =>
                    setArea(e.target.value)
                  }
                  placeholder="e.g. Savar"
                  minLength={2}
                  maxLength={100}
                  required
                />
              </label>

              <label>
                Property type

                <select
                  className={fieldClass}
                  value={type}
                  onChange={(e) =>
                    setType(e.target.value)
                  }
                >
                  <option>Flat</option>
                  <option>Room</option>
                  <option>Sublet</option>
                  <option>Shared accommodation</option>
                </select>
              </label>

              <label>
                Monthly rent (BDT)

                <input
                  type="number"
                  min={1}
                  max={1000000}
                  step={1}
                  value={rent}
                  onChange={(e) =>
                    setRent(e.target.value)
                  }
                  required
                />
              </label>

            </div>

            <label className="block">
              Property description

              <textarea
                className={fieldClass}
                rows={4}
                maxLength={2000}
                value={description}
                onChange={(e) =>
                  setDescription(e.target.value)
                }
                placeholder="Describe the rooms, facilities and rental conditions."
              />
            </label>

            {/* Photo selection and preview */}

            <PropertyPhotoPicker
              files={photoFiles}
              onChange={setPhotoFiles}
              disabled={busy}
            />

            <p className="text-xs opacity-70">
              Upload genuine photographs of the
              property. Your listing will become
              available after the selected photos
              have been saved successfully.
            </p>

            <button
              className="primary-button"
              disabled={busy}
              type="submit"
            >
              {busy
                ? "Publishing property..."
                : "Publish property"}
            </button>

          </fieldset>

        </form>
      )}

      {/* Tenant property search */}

      {!landlord && (
        <div className="rs-feature-card grid gap-3 md:grid-cols-3">

          <label>
            <span className="flex items-center gap-2">
              <Search size={16} />
              Search
            </span>

            <input
              value={search}
              onChange={(e) =>
                setSearch(e.target.value)
              }
              placeholder="Area, district, type or title"
            />
          </label>

          <label>
            District

            <select
              className={fieldClass}
              value={filterDistrict}
              onChange={(e) =>
                setFilterDistrict(e.target.value)
              }
            >

              <option value="">
                All districts
              </option>

              {districts.map((item) => (
                <option key={item}>
                  {item}
                </option>
              ))}

            </select>
          </label>

          <label>
            Maximum rent (BDT)

            <input
              type="number"
              min={0}
              value={maxRent}
              onChange={(e) =>
                setMaxRent(e.target.value)
              }
              placeholder="Your budget"
              aria-invalid={invalidRent}
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-3">
            <p role="status" className="text-sm">
              {invalidRent ? "Enter a non-negative monthly rent." :
                !loading && !propertyError ? `${filtered.length} of ${properties.length} loaded properties` : ""}
            </p>
            <button
              type="button"
              className="min-h-11 text-sm font-semibold underline"
              disabled={!hasFilters}
              onClick={() => { setSearch(""); setFilterDistrict(""); setMaxRent(""); }}
            >
              Clear filters
            </button>
          </div>

        </div>
      )}

      {!requestsLoading && !requestError && requests.length > 0 && (
        <button
          type="button"
          className="min-h-11 text-sm font-semibold underline"
          onClick={() => document.getElementById("rental-requests")?.focus()}
        >
          {landlord ? "Review incoming requests" : "View my rental requests"} ({requests.length})
        </button>
      )}

      {/* Property listings */}

      {loading ? (
        <p>Loading properties...</p>

      ) : propertyError ? (
        <p role="alert">
          {propertyError}
        </p>

      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-10 text-center">

          <House
            size={40}
            className="mx-auto mb-4 text-[var(--accent)] opacity-70"
          />

          <h3 className="text-xl font-bold">
            No properties found
          </h3>

          <p className="mt-2 opacity-70">
            {landlord
              ? "Publish your first property to get started."
              : hasFilters ? "Try different filters or clear them to see all loaded properties."
              : "No matching properties have been published yet."}
          </p>

        </div>

      ) : (
        <div className="grid min-w-0 gap-5 md:grid-cols-2">

          {filtered.map((property) => {

            const existing = requests.find(
              (item) =>
                item.propertyId === property.id
            );

            return (
              <article
                key={property.id}
                className="rs-feature-card min-w-0 space-y-4 overflow-hidden"
              >

                {/* Actual property photo gallery */}

                <PropertyGallery
                  photos={property.photoSlots}
                  title={property.title}
                />

                {/* Property information */}

                <div className="flex flex-wrap items-center justify-between gap-2">

                  <span className="rounded-full bg-[var(--rs-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)]">
                    {property.type}
                  </span>

                  <span
                    className={
                      "rounded-full px-3 py-1.5 text-xs font-semibold " +
                      (property.moderationBlocked
                        ? "bg-red-500/10 text-red-500"
                        : property.available
                        ? "bg-green-500/10 text-[var(--accent)]"
                        : "bg-[var(--background)] opacity-75")
                    }
                  >
                    {property.moderationBlocked
                      ? "Blocked"
                      : property.available
                      ? "Available"
                      : "Unavailable"}
                  </span>

                </div>

                <h3 className="break-words text-xl font-bold">
                  {property.title}
                </h3>

                <p className="flex items-center gap-2 break-words text-sm">

                  <MapPin
                    size={16}
                    className="shrink-0 text-[var(--accent)]"
                  />

                  {property.area}, {property.district}

                </p>

                <p className="text-2xl font-bold text-[var(--accent)]">

                  ৳{property.rent.toLocaleString("en-BD")}

                  <span className="text-sm font-normal">
                    {" "}/ month
                  </span>

                </p>

                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed opacity-80">
                  {property.description ||
                    "No description provided."}
                </p>

                <p className="text-xs opacity-70">
                  {property.moderationBlocked
                    ? "Blocked by an administrator."
                    : property.available
                    ? "Availability reported by landlord."
                    : "Currently unavailable or unpublished."}
                </p>

                {/* Landlord photo management */}

                {landlord && (
                  <PropertyPhotoManager
                    propertyId={property.id}
                    photos={property.photoSlots}
                    blocked={
                      property.moderationBlocked === true
                    }
                    disabled={busy}
                  />
                )}

                {/* Property actions */}

                {landlord ? (
                  <button
                    type="button"
                    className="primary-button"
                    disabled={
                      busy ||
                      property.moderationBlocked === true
                    }
                    onClick={() =>
                      toggleAvailability(property)
                    }
                  >

                    {property.moderationBlocked
                      ? "Blocked by administrator"
                      : property.available
                      ? "Mark unavailable"
                      : "Make available"}

                  </button>

                ) : (
                  <button
                    type="button"
                    className="primary-button"
                    disabled={
                      busy ||
                      requestsLoading ||
                      !!requestError ||
                      !!existing ||
                      !property.available ||
                      property.moderationBlocked === true
                    }
                    onClick={() =>
                      sendRequest(property)
                    }
                  >

                    {existing
                      ? `Request ${existing.status}`
                      : "Send rental request"}

                  </button>
                )}

              </article>
            );
          })}

        </div>
      )}

      {/* Rental requests */}

      <div className="space-y-4 border-t border-[var(--border)] pt-6">

        <h2 id="rental-requests" tabIndex={-1} className="flex items-center gap-2 text-2xl font-bold">

          <ClipboardList />

          {landlord
            ? "Incoming requests"
            : "My rental requests"}

        </h2>

        {requestsLoading ? (
          <p>Loading requests...</p>

        ) : requestError ? (
          <p role="alert">
            {requestError}
          </p>

        ) : requests.length === 0 ? (
          <div className="rs-feature-card">
            <p className="opacity-70">
              No rental requests yet.
            </p>
          </div>

        ) : (
          requests.map((item) => (
            <div
              key={item.id}
              className="rs-feature-card flex flex-wrap items-center justify-between gap-4"
            >

              <div className="min-w-0">

                <h3 className="break-words font-bold">
                  {item.propertyTitle}
                </h3>

                <p className="mt-2 text-sm capitalize">

                  Status:{" "}

                  <span
                    className={
                      "rounded-full px-3 py-1 text-xs font-semibold " +
                      (item.status === "accepted"
                        ? "bg-green-500/10 text-[var(--accent)]"
                        : item.status === "rejected"
                        ? "bg-red-500/10 text-red-500"
                        : "bg-amber-500/10")
                    }
                  >
                    {item.status}
                  </span>

                </p>

              </div>

              <div className="flex flex-wrap gap-2">

                {item.status !== "rejected" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      startRentalConversation(item)
                    }
                    className="rounded-xl border border-[var(--border)] px-4 py-2 text-sm"
                  >
                    Open conversation
                  </button>
                )}

                {landlord &&
                  item.status === "pending" && (
                    <>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          respondToRequest(
                            item.id,
                            "accepted"
                          )
                        }
                        className="rounded-lg bg-[#32664a] px-4 py-2 text-sm text-white"
                      >
                        Accept
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          respondToRequest(
                            item.id,
                            "rejected"
                          )
                        }
                        className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm"
                      >
                        Reject
                      </button>

                    </>
                  )}

              </div>

            </div>
          ))
        )}

      </div>

      {/* Marketplace limits */}

      <p className="text-center text-xs opacity-60">
        Showing up to 100 property records.
        Always verify property information before
        making any real-world payment.
      </p>

    </section>
  );
}
