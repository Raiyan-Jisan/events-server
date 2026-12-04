import "dotenv/config";
import express from "express";
import cors from "cors";
import { MongoClient, ObjectId, ServerApiVersion } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";

const app = express();
const port = process.env.PORT || 8000;

app.use(cors());
app.use(express.json());

// ---------- MongoDB ----------
const client = new MongoClient(process.env.MONGODB_URI, {
  serverApi: { version: ServerApiVersion.v1, deprecationErrors: true },
});
let eventsCollection;
let joinsCollection;

async function connectDB() {
  if (eventsCollection) return;
  await client.connect();
  const db = client.db("eventsDB");
  eventsCollection = db.collection("events");
  joinsCollection = db.collection("joins");
  // একই user একই event দুবার join করতে পারবে না
  await joinsCollection.createIndex(
    { eventId: 1, userEmail: 1 },
    { unique: true },
  );
  console.log("MongoDB connected");
}

// প্রতি রিকোয়েস্টের আগে DB কানেক্ট নিশ্চিত করে (Vercel-এর জন্য দরকার)
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: "Database connection failed" });
  }
});

// ---------- JWT যাচাই ----------
let JWKS;
const getJWKS = () => {
  if (!JWKS) {
    JWKS = createRemoteJWKSet(
      new URL(`${process.env.CLIENT_URL}/api/auth/jwks`),
    );
  }
  return JWKS;
};

const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).send({ message: "Unauthorized access" });
  }
  const token = authHeader.split(" ")[1];

  try {
    const { payload } = await jwtVerify(token, getJWKS());
    if (!payload.email) {
      return res.status(401).send({ message: "Unauthorized access" });
    }
    req.user = payload; // এখান থেকে req.user.email পাওয়া যাবে
    next();
  } catch (error) {
    return res.status(401).send({ message: "Invalid or expired token" });
  }
};

// ---------- হেল্পার ----------
const EVENT_TYPES = [
  "Cleanup",
  "Plantation",
  "Donation",
  "Food Distribution",
  "Education",
  "Health Camp",
  "Other",
];

// বাংলাদেশের আজকের তারিখ (YYYY-MM-DD)
const todayInDhaka = () =>
  new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().split("T")[0];

const isValidId = (id) => /^[0-9a-fA-F]{24}$/.test(id);

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ঠিক থাকলে null, ভুল থাকলে error মেসেজ ফেরত দেয়
const validateEvent = (data, existingDate = null) => {
  const { title, description, eventType, thumbnail, location, eventDate } =
    data;

  if (!title || title.trim().length < 5)
    return "Title must be at least 5 characters";
  if (!description || description.trim().length < 20)
    return "Description must be at least 20 characters";
  if (!EVENT_TYPES.includes(eventType))
    return "Please select a valid event type";
  try {
    new URL(thumbnail);
  } catch {
    return "Thumbnail must be a valid image URL";
  }
  if (!location || location.trim().length < 3) return "Location is required";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate || ""))
    return "Event date is invalid";
  // নতুন বা বদলানো তারিখ অবশ্যই ভবিষ্যতের হতে হবে
  if (eventDate !== existingDate && eventDate <= todayInDhaka())
    return "Event date must be in the future";

  return null;
};

const pickEventFields = (data) => ({
  title: data.title.trim(),
  description: data.description.trim(),
  eventType: data.eventType,
  thumbnail: data.thumbnail.trim(),
  location: data.location.trim(),
  eventDate: data.eventDate,
});

// ---------- সার্ভার চালু ----------
if (process.env.NODE_ENV !== "production") {
  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
}

export default app;