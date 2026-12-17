import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { hash, argon2id } from 'argon2';
import { connect, disconnect, model } from 'mongoose';
import { validateEnvironment } from '../src/config/config.js';
import { User, UserSchema } from '../src/modules/users/user.schema.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const bootstrap = validateEnvironment(process.env);
const email = process.env.ASIANATURE_ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ASIANATURE_ADMIN_PASSWORD;
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length < 16) {
  throw new Error('Supply a valid admin email and a password of at least 16 characters.');
}

await connect(String(bootstrap.MONGODB_URI), { serverSelectionTimeoutMS: 5000, autoIndex: false });
try {
  const users = model(User.name, UserSchema);
  const result = await users.updateOne(
    { email },
    {
      $setOnInsert: {
        email,
        passwordHash: await hash(password, { type: argon2id }),
        emailVerified: true,
        roles: ['admin'],
        permissions: [
          'resource.read',
          'resource.manage',
          'resource.publish',
          'message.read',
          'message.manage',
          'user.read',
          'audit.read',
        ],
      },
    },
    { upsert: true },
  );
  if (!result.upsertedCount)
    throw new Error('This email already exists. Existing accounts are unchanged.');
  console.log('Administrator created.');
} finally {
  await disconnect();
}
