import "dotenv/config";
import express from "express";
import cors from "cors";
import session from "express-session";
import MongoStore from "connect-mongo";
import mongoose from "mongoose";
import Hello from "./Hello";
import Lab5 from "./Lab5/index";
import seedIfEmpty from "./Kambaz/Database/seed";
import UserRoutes from "./Kambaz/Users/routes";
import CourseRoutes from "./Kambaz/Courses/routes";
import ModuleRoutes from "./Kambaz/Modules/routes";
import AssignmentRoutes from "./Kambaz/Assignments/routes";
import EnrollmentRoutes from "./Kambaz/Enrollments/routes";
import PazzaRoutes from "./Kambaz/Pazza/routes";

const CONNECTION_STRING =
  process.env.DATABASE_CONNECTION_STRING || "mongodb://127.0.0.1:27017/kambaz";
const isProduction = process.env.SERVER_ENV !== "development";

mongoose
  .connect(CONNECTION_STRING)
  .then(() => console.log("Connected to MongoDB"))
  .then(seedIfEmpty)
  .catch((e) => console.error("MongoDB startup failed:", e.message));

const app = express();
// Render (and most hosts) terminate HTTPS at a proxy in front of the app;
// trust it so secure session cookies are still set.
if (isProduction) app.set("trust proxy", 1);

// CLIENT_URL may list several origins, comma separated
// (e.g. the Vercel production URL and localhost).
const allowedOrigins = (process.env.CLIENT_URL || "http://localhost:3000")
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean);
app.use(
  cors({
    credentials: true,
    origin: (origin, callback) =>
      callback(null, !origin || allowedOrigins.includes(origin)),
  }),
);

const sessionOptions: session.SessionOptions = {
  secret: process.env.SESSION_SECRET || "kambaz",
  resave: false,
  saveUninitialized: false,
  // sessions live in MongoDB so a restart (or Render waking from sleep)
  // doesn't sign everyone out
  store: MongoStore.create({
    mongoUrl: CONNECTION_STRING,
    collectionName: "sessions",
    ttl: 14 * 24 * 60 * 60,
  }),
};
if (isProduction) {
  // client and server are on different domains, so the cookie must be
  // sent cross-site
  sessionOptions.proxy = true;
  sessionOptions.cookie = {
    sameSite: "none",
    secure: true,
    maxAge: 14 * 24 * 60 * 60 * 1000,
  };
}
app.use(session(sessionOptions));
app.use(express.json());

UserRoutes(app);
CourseRoutes(app);
ModuleRoutes(app);
AssignmentRoutes(app);
EnrollmentRoutes(app);
PazzaRoutes(app);
Lab5(app);
Hello(app);

app.listen(process.env.PORT || 4000);
