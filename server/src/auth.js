import jwt from "jsonwebtoken";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { fail, publicUser, licensed } from "./domain.js";
export const hash = (v) => createHash("sha256").update(v).digest("hex");
export const config = {
  business: {
    secret: () => process.env.JWT_SECRET,
    cookie: "unipos_session",
    aud: "unipos-business",
  },
  admin: {
    secret: () => process.env.ADMIN_JWT_SECRET,
    cookie: "unipos_admin",
    aud: "unipos-admin",
  },
};
export async function issue(db, res, user, kind) {
  const c = config[kind],
    id = randomUUID(),
    expires = new Date(Date.now() + (kind === "business" ? 365 : 1) * 86400000);
  await db.query(
    "INSERT INTO sessions(id,subject_id,kind,expires_at) VALUES($1,$2,$3,$4)",
    [id, user.id, kind, expires],
  );
  const token = jwt.sign({ kind }, c.secret(), {
    algorithm: "HS256",
    subject: user.id,
    jwtid: id,
    issuer: "unipos",
    audience: c.aud,
    expiresIn: kind === "business" ? "365d" : "1d",
  });
  res.cookie(c.cookie, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: expires - Date.now(),
    path: "/api",
  });
}
export function authenticate(db, kind, requireLicense = true) {
  return async (req, res, next) => {
    try {
      const c = config[kind];
      let claims;
      try {
        claims = jwt.verify(req.cookies[c.cookie], c.secret(), {
          algorithms: ["HS256"],
          issuer: "unipos",
          audience: c.aud,
        });
      } catch {
        fail(401, "Please sign in");
      }
      if (claims.kind !== kind) fail(401, "Invalid session");
      const session = await db.query(
        "SELECT id FROM sessions WHERE id=$1 AND subject_id=$2 AND kind=$3 AND expires_at>now()",
        [claims.jti, claims.sub, kind],
      );
      if (!session.rowCount) fail(401, "Session ended");
      const { rows } = await db.query(
        kind === "admin"
          ? "SELECT * FROM admin_users WHERE id=$1"
          : "SELECT * FROM users WHERE id=$1",
        [claims.sub],
      );
      const user = rows[0];
      if (!user) fail(401, "Account unavailable");
      if (kind === "business") {
        if (["pending", "rejected", "revoked"].includes(user.status))
          fail(403, "Account has not been approved or has been revoked");
        if (requireLicense && !licensed(user))
          fail(402, "Annual license has expired or requires payment");
      }
      req.user = user;
      req.sessionId = claims.jti;
      req.authKind = kind;
      next();
    } catch (e) {
      next(e);
    }
  };
}
export async function oneTimeToken(db, user, purpose, hours = 24) {
  const token = randomBytes(32).toString("hex");
  await db.query("DELETE FROM tokens WHERE user_id=$1 AND purpose=$2", [
    user.id,
    purpose,
  ]);
  await db.query(
    "INSERT INTO tokens(hash,user_id,purpose,expires_at) VALUES($1,$2,$3,$4)",
    [hash(token), user.id, purpose, new Date(Date.now() + hours * 3600000)],
  );
  return token;
}
export async function consumeToken(c, token, purpose) {
  const { rows } = await c.query(
    "DELETE FROM tokens WHERE hash=$1 AND purpose=$2 AND expires_at>now() RETURNING user_id",
    [hash(token), purpose],
  );
  if (!rows[0]) fail(400, "Link is invalid or expired");
  return rows[0].user_id;
}
