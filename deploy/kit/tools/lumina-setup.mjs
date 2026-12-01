// Lumina Stock offline installer helper. Run by Install-LuminaKit.ps1 with DATABASE_URL set.
//
//   node lumina-setup.mjs create --store "Ali Traders" --owner "Ali" --email owner@x.pk [--phone ..] [--city ..]
//   node lumina-setup.mjs reset            new temporary password for the store owner
//   node lumina-setup.mjs status           how many stores / users the database has
//
// The last line of output is always one JSON object starting with {"result": ...}
// so the PowerShell installer can read it; anything else is log text.
import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && i + 1 < process.argv.length ? process.argv[i + 1].trim() : "";
}

function newPassword(length = 10) {
  // No 0/O/1/l/I so it can be read off the screen and typed without mistakes.
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < length; i++) out += chars[randomInt(chars.length)];
  return out;
}

function reply(obj) {
  console.log(JSON.stringify(obj));
}

async function create() {
  const store = arg("store");
  const owner = arg("owner") || "Store Owner";
  const email = (arg("email") || "owner@lumina.local").toLowerCase();
  if (!store) return reply({ result: "error", message: "--store is required" });

  const stores = await prisma.organization.count();
  if (stores > 0) {
    const existing = await prisma.organization.findFirst({ orderBy: { createdAt: "asc" }, select: { name: true } });
    return reply({ result: "exists", store: existing?.name ?? "" });
  }
  if (await prisma.user.findUnique({ where: { email } })) {
    return reply({ result: "error", message: `A user with email ${email} already exists.` });
  }

  const password = newPassword();
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.organization.create({
    data: {
      name: store,
      phone: arg("phone") || null,
      address: arg("city") || null,
      currencyCode: "PKR",
      // A shop's own installation has no plan limits (FREE allows only 100 products).
      subscriptionStatus: "ENTERPRISE",
      onboardingComplete: true,
      businessType: "BOTH",
      activeMode: "RETAIL",
      users: { create: { email, name: owner, passwordHash, role: "OWNER" } },
    },
  });
  reply({ result: "created", store, email, password });
}

async function reset() {
  const owner = await prisma.user.findFirst({
    where: { role: "OWNER" },
    orderBy: { createdAt: "asc" },
    include: { organization: { select: { name: true } } },
  });
  if (!owner) return reply({ result: "error", message: "No store owner account found in the database." });
  const password = newPassword();
  await prisma.user.update({ where: { id: owner.id }, data: { passwordHash: await bcrypt.hash(password, 12) } });
  reply({ result: "reset", store: owner.organization?.name ?? "", email: owner.email, password });
}

async function status() {
  reply({ result: "status", stores: await prisma.organization.count(), users: await prisma.user.count() });
}

const command = process.argv[2];
const actions = { create, reset, status };
try {
  if (!actions[command]) reply({ result: "error", message: `Unknown command '${command ?? ""}'. Use create, reset or status.` });
  else await actions[command]();
} catch (error) {
  console.error(error);
  reply({ result: "error", message: String(error?.message ?? error).split("\n").filter(Boolean).pop() });
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
