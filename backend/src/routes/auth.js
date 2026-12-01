import { Router } from "express";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import bcrypt from "bcrypt";
import rateLimit from "express-rate-limit";
import { config } from "../config.js";
import { query } from "../db/pool.js";
import { privateUser } from "../db/mappers.js";
import { requireAuth, signToken } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import { loginSchema, registerSchema } from "../schemas.js";
import { sendVerificationEmail } from "../mailer.js";
import { ApiError, newId } from "../utils.js";

const router = Router();

const sha256 = (v) => createHash("sha256").update(v).digest("hex");
// The raw token goes in the e-mail; only its hash is stored, so a DB leak can't be used to verify accounts.
const makeVerifyToken = () => { const raw = randomBytes(32).toString("hex"); return { raw, hash: sha256(raw) }; };

// Slows down password guessing. Disabled in tests.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 50,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.isTest,
  handler: (_req, _res, next) => next(new ApiError(429, "Too many attempts. Try again in a few minutes.", "RATE_LIMITED")),
});

// A real bcrypt hash of a random string. Compared against when the e-mail is unknown so
// "wrong e-mail" and "wrong password" take the same time and give the same answer.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", config.bcryptRounds);

/** POST /api/auth/register: create an UNVERIFIED account and e-mail a verification link. No token until verified. */
router.post("/register", authLimiter, validateBody(registerSchema), async (req, res) => {
  const { name, email, password, phone, campus, gender } = req.body;
  const exists = await query("SELECT 1 FROM users WHERE email = $1", [email]);
  if (exists.rowCount) throw new ApiError(409, "An account with this email already exists.", "EMAIL_TAKEN");
  const hash = await bcrypt.hash(password, config.bcryptRounds);
  const verify = makeVerifyToken();
  await query(
    `INSERT INTO users (id, name, email, password_hash, phone, campus, gender, email_verified, verify_token_hash, verify_expires)
     VALUES ($1,$2,$3,$4,$5,$6,$7,FALSE,$8, now() + interval '24 hours')`,
    [newId(), name, email, hash, phone, campus, gender, verify.hash]
  );
  // A mail failure must not lose the account: the user can ask for a new link.
  await sendVerificationEmail(email, name, verify.raw).catch((e) => console.error("Could not send verification email:", e.message));
  res.status(201).json({ needsVerification: true, email });
});

/** POST /api/auth/verify-email: the link's token flips the account to verified. */
router.post("/verify-email", authLimiter, validateBody(z.object({ token: z.string({ error: "Token is required." }).min(20).max(200) })), async (req, res) => {
  const { rows } = await query(
    `UPDATE users SET email_verified = TRUE, verify_token_hash = NULL, verify_expires = NULL
     WHERE verify_token_hash = $1 AND verify_expires > now() RETURNING id`,
    [sha256(req.body.token)]
  );
  if (!rows[0]) throw new ApiError(400, "This verification link is invalid or has expired.", "INVALID_VERIFY_TOKEN");
  res.json({ verified: true });
});

/** POST /api/auth/resend-verification: new link for an unverified account. Same answer whether or not the e-mail exists. */
router.post("/resend-verification", authLimiter, validateBody(loginSchema.pick({ email: true })), async (req, res) => {
  const verify = makeVerifyToken();
  const { rows } = await query(
    `UPDATE users SET verify_token_hash = $2, verify_expires = now() + interval '24 hours'
     WHERE email = $1 AND email_verified = FALSE RETURNING name, email`,
    [req.body.email, verify.hash]
  );
  if (rows[0]) await sendVerificationEmail(rows[0].email, rows[0].name, verify.raw).catch((e) => console.error("Could not send verification email:", e.message));
  res.json({ ok: true });
});

/** POST /api/auth/login: check the password against the stored hash, return a JWT. */
router.post("/login", authLimiter, validateBody(loginSchema), async (req, res) => {
  const { email, password } = req.body;
  const { rows } = await query("SELECT * FROM users WHERE email = $1", [email]);
  const user = rows[0];
  const valid = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !valid) throw new ApiError(401, "Email or password is incorrect.", "INVALID_CREDENTIALS");
  if (!user.email_verified) throw new ApiError(403, "Please verify your email first. Check your inbox for the link.", "EMAIL_NOT_VERIFIED");
  res.json({ token: signToken(user.id), user: privateUser(user) });
});

/** GET /api/auth/me: the signed-in user (used by the frontend to restore a session on reload). */
router.get("/me", requireAuth, (req, res) => res.json(privateUser(req.user)));

export default router;
