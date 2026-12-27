import { z } from 'zod';
import { BUCKETS } from './cricket';

export const emailSchema = z
  .string({ required_error: 'Email is required' })
  .trim()
  .toLowerCase()
  .email('Enter a valid email address')
  .max(254);

export const passwordSchema = z
  .string({ required_error: 'Password is required' })
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')
  .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), 'Password needs at least one letter and one number');

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string({ required_error: 'Name is required' }).trim().min(2, 'Name must be at least 2 characters').max(40, 'Name is too long'),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required').max(128),
});

export const predictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(20),
  bucket: z.enum(BUCKETS, { errorMap: () => ({ message: `bucket must be one of ${BUCKETS.join(', ')}` }) }),
});

export const chatSchema = z.object({
  text: z.string({ required_error: 'Message text is required' }).trim().min(1, 'Message cannot be empty').max(280, 'Message is too long (max 280 characters)'),
});

export const askSchema = z.object({
  question: z.string({ required_error: 'Question is required' }).trim().min(2, 'Question is too short').max(300, 'Question is too long (max 300 characters)'),
});

export const simulateSchema = z
  .object({
    action: z.enum(['tick', 'pause', 'resume', 'restart_cycle', 'finish_over']).default('tick'),
    count: z.coerce.number().int().min(1).max(60).default(1),
  })
  .default({ action: 'tick', count: 1 });

export const ballsQuerySchema = z.object({ since: z.coerce.number().int().min(0).default(0) });

export const wsClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping'), t: z.number().optional() }),
  z.object({ type: z.literal('subscribe'), matchId: z.string().max(64), since: z.number().int().min(0).optional() }),
]);

export const prefsSchema = z.object({ wicketPush: z.boolean().optional(), name: z.string().trim().min(2).max(40).optional() });

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().max(300), auth: z.string().max(300) }),
});
