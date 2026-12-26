import { z } from "zod";

// Keep in sync with registerBody/loginBody in apps/api/src/routes/auth.ts.
// The API checks everything again; these show field errors before a request is sent.
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

const email = z
  .string()
  .trim()
  .min(1, "Enter your email address")
  .max(254, "Email address is too long")
  .pipe(z.email("Enter a valid email address"));

export const registerSchema = z.object({
  email,
  password: z
    .string()
    .min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters`)
    .max(PASSWORD_MAX, `Password must be at most ${PASSWORD_MAX} characters`),
  // Optional: a blank name is left out of the request.
  displayName: z
    .string()
    .trim()
    .max(100, "Name must be at most 100 characters")
    .transform((name) => name || undefined),
});

// No minimum length at sign-in, so a policy change never locks out existing accounts.
export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password").max(PASSWORD_MAX, `Password must be at most ${PASSWORD_MAX} characters`),
});
