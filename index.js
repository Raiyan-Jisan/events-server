import "dotenv/config";
import express from "express";
import cors from "cors";
import { MongoClient, ObjectId, ServerApiVersion } from "mongodb";
import { createRemoteJWKSet, jwtVerify } from "jose";

const app = express();
const port = process.env.PORT || 8000;

app.use(cors({ origin: process.env.CLIENT_URL }));
app.use(express.json());

// MongoDB setup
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
  // Prevent duplicate joins by the same user on an event
  await joinsCollection.createIndex(
    { eventId: 1, userEmail: 1 },
    { unique: true },
  );
  console.log("MongoDB connected");
}

// Ensure DB connection before handling requests (helpful on serverless platforms)
app.use(async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: "Database connection failed" });
  }
});

// JWT verification using remote JWKS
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
    req.user = payload;
    next();
  } catch (error) {
    return res.status(401).send({ message: "Invalid or expired token" });
  }
};

// Helpers and validation
const EVENT_TYPES = [
  "Cleanup",
  "Plantation",
  "Donation",
  "Food Distribution",
  "Education",
  "Health Camp",
  "Other",
];

// Current date in Asia/Dhaka (YYYY-MM-DD)
const todayInDhaka = () =>
  new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().split("T")[0];

const isValidId = (id) => /^[0-9a-fA-F]{24}$/.test(id);

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Returns error message if invalid, otherwise null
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
  // New or updated date must be in the future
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

// Public routes
app.get("/", (req, res) => {
  res.send("Community Events Server is running");
});

// Upcoming events with optional limit, type filter, and search
app.get("/events", async (req, res) => {
  const { type, search, limit } = req.query;

  const query = { eventDate: { $gte: todayInDhaka() } };
  if (type && type !== "All") query.eventType = type;
  if (search) query.title = { $regex: escapeRegex(search), $options: "i" };

  let cursor = eventsCollection
    .find(query)
    .sort({ eventDate: 1, createdAt: -1 });
  const max = parseInt(limit);
  if (max > 0) cursor = cursor.limit(max);

  res.send(await cursor.toArray());
});

app.get("/events/:id", async (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).send({ message: "Invalid event id" });
  }
  const event = await eventsCollection.findOne({ _id: new ObjectId(id) });
  if (!event) return res.status(404).send({ message: "Event not found" });
  res.send(event);
});

// Create event (protected)
app.post("/events", verifyToken, async (req, res) => {
  const error = validateEvent(req.body);
  if (error) return res.status(400).send({ message: error });

  const newEvent = {
    ...pickEventFields(req.body),
    creatorEmail: req.user.email,
    creatorName: req.user.name || "",
    createdAt: new Date(),
  };
  const result = await eventsCollection.insertOne(newEvent);
  res.status(201).send(result);
});

// Manage routes (protected)
app.get("/my-events", verifyToken, async (req, res) => {
  const events = await eventsCollection
    .find({ creatorEmail: req.user.email })
    .sort({ eventDate: 1 })
    .toArray();
  res.send(events);
});

app.put("/events/:id", verifyToken, async (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).send({ message: "Invalid event id" });
  }
  const event = await eventsCollection.findOne({ _id: new ObjectId(id) });
  if (!event) return res.status(404).send({ message: "Event not found" });
  if (event.creatorEmail !== req.user.email) {
    return res
      .status(403)
      .send({ message: "You can only update your own events" });
  }

  const error = validateEvent(req.body, event.eventDate);
  if (error) return res.status(400).send({ message: error });

  const result = await eventsCollection.updateOne(
    { _id: event._id },
    { $set: { ...pickEventFields(req.body), updatedAt: new Date() } },
  );
  res.send(result);
});

app.delete("/events/:id", verifyToken, async (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).send({ message: "Invalid event id" });
  }
  const event = await eventsCollection.findOne({ _id: new ObjectId(id) });
  if (!event) return res.status(404).send({ message: "Event not found" });
  if (event.creatorEmail !== req.user.email) {
    return res
      .status(403)
      .send({ message: "You can only delete your own events" });
  }

  const result = await eventsCollection.deleteOne({ _id: event._id });
  await joinsCollection.deleteMany({ eventId: id });
  res.send(result);
});

// Join routes (protected)
app.post("/events/:id/join", verifyToken, async (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).send({ message: "Invalid event id" });
  }
  const event = await eventsCollection.findOne({ _id: new ObjectId(id) });
  if (!event) return res.status(404).send({ message: "Event not found" });
  if (event.eventDate < todayInDhaka()) {
    return res.status(400).send({ message: "This event has already ended" });
  }

  const joinDoc = {
    eventId: id,
    eventTitle: event.title,
    eventDate: event.eventDate,
    userEmail: req.user.email,
    userName: req.user.name || "",
    joinedAt: new Date(),
  };

  try {
    const result = await joinsCollection.insertOne(joinDoc);
    res.status(201).send(result);
  } catch (error) {
    if (error.code === 11000) {
      return res
        .status(409)
        .send({ message: "You have already joined this event" });
    }
    throw error;
  }
});

app.get("/events/:id/joined", verifyToken, async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidId(id)) {
      return res.status(400).send({ message: "Invalid event id" });
    }
    const found = await joinsCollection.findOne({
      eventId: id,
      userEmail: req.user.email,
    });
    res.send({ joined: !!found });
  } catch (error) {
    next(error);
  }
});

app.get("/my-joined-events", verifyToken, async (req, res, next) => {
  try {
    const joins = await joinsCollection
      .find({ userEmail: req.user.email })
      .toArray();
    const ids = joins
      .filter((j) => isValidId(j.eventId))
      .map((j) => new ObjectId(j.eventId));
    const events = await eventsCollection
      .find({ _id: { $in: ids } })
      .sort({ eventDate: 1 })
      .toArray();

    const joinedAtMap = Object.fromEntries(
      joins.map((j) => [j.eventId, j.joinedAt]),
    );
    res.send(
      events.map((e) => ({ ...e, joinedAt: joinedAtMap[e._id.toString()] })),
    );
  } catch (error) {
    next(error);
  }
});
// Public: number of people who joined an event
app.get("/events/:id/participants", async (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).send({ message: "Invalid event id" });
  }
  const count = await joinsCollection.countDocuments({ eventId: id });
  res.send({ count });
});

// Leave an event the user has joined
app.delete("/events/:id/join", verifyToken, async (req, res) => {
  const { id } = req.params;
  if (!isValidId(id)) {
    return res.status(400).send({ message: "Invalid event id" });
  }
  // Public: live platform numbers for the home page
app.get("/stats", async (req, res) => {
  const today = todayInDhaka();

  const [upcomingEvents, totalEvents, totalJoins, volunteers] =
    await Promise.all([
      eventsCollection.countDocuments({ eventDate: { $gte: today } }),
      eventsCollection.countDocuments(),
      joinsCollection.countDocuments(),
      joinsCollection.distinct("userEmail"),
    ]);

  res.send({
    upcomingEvents,
    totalEvents,
    totalJoins,
    volunteers: volunteers.length,
  });
});

  const result = await joinsCollection.deleteOne({
    eventId: id,
    userEmail: req.user.email,
  });

  if (result.deletedCount === 0) {
    return res.status(404).send({ message: "You have not joined this event" });
  }
  res.send(result);
});

// Start server locally
if (process.env.NODE_ENV !== "production") {
  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
}

// 404 and error handlers (keep at the bottom)
app.use((req, res) => {
  res.status(404).send({ message: "Route not found" });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send({ message: "Internal server error" });
});

export default app;