const express = require("express");
const { Client, Poll } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const { LocalAuth } = require("whatsapp-web.js");

const API_KEY = process.env.API_KEY ?? "secret";
const COZY_POLL_CHAT_ID = process.env.COZY_POLL_CHAT_ID ?? "32499765192@c.us"; // 32479315864-1501838622@g.us

const app = express();
const pinPoll = require("./pin-poll");
app.use(express.json());

app.use((req, res, next) => {
  if (req.path === "/") {
    return next();
  }

  const apiKey = req.headers["x-api-key"] ?? req.query.apiKey;

  if (!apiKey || apiKey !== API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  next();
});

const whatsApp = new Client({
  authTimeoutMs: 180000,
  authStrategy: new LocalAuth({
    dataPath: "./.browser_cache",
  }),
  puppeteer: {
    timeout: 180000,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  },
});

async function restart(error) {
  console.error("Restarting WhatsApp:", error.message ?? error);
  setTimeout(() => process.exit(1), 15000);
  try {
    await whatsApp.destroy();
  } finally {
    process.exit(1);
  }
}

const isReady = require("./readiness")(whatsApp, restart);

whatsApp.once("ready", async () => {
  console.log("WhatsApp is ready");

  // const message = await whatsApp.sendMessage(
  //   "32499765192@c.us",
  //   new Poll(`🔴⚫ Cozy Zunday (vanaf 17u)`, [
  //     "Ik zal er voor 18u zijn",
  //     "Ik zal er ten laatste om 19u zijn",
  //   ])
  // );

  // // https://www.calculator.net/time-duration-calculator.html?today=12%2F06%2F2025&starthour2=10&startmin2=00&startsec2=0&startunit2=a&ageat=12%2F07%2F2025&endhour2=10&endmin2=00&endsec2=0&endunit2=p&ctype=2&x=Calculate#twodates
  // const pinDurationInSeconds = 129600;
  // await message.pin(pinDurationInSeconds);

  // Get all chats
  // const chats = await whatsApp.getChats();

  // Filter individual chats
  // const individuals = chats.filter((chat) => !chat.isGroup);

  // console.log(`Found ${individuals.length} individuals:`);
  // individuals.forEach((individual) => {
  //   console.log(`- ${individual.name} (${individual.id._serialized})`);
  // });

  // Filter group chats
  // const groups = chats.filter((chat) => chat.isGroup);

  // console.log(`Found ${groups.length} groups:`);
  // groups.forEach((group) => {
  //   console.log(`- ${group.name} (${group.id._serialized})`);
  // });

  // const group = groups.filter((x) => x.id._serialized === "32479315864-1501838622@g.us")[0];
  // console.log(group.lastMessage);
});

whatsApp.on("qr", (qr) => {
  console.log(`QR: ${qr}`);

  qrcode.generate(qr, {
    small: true,
  });
});

whatsApp.on("disconnected", (reason) => {
  console.warn("WhatsApp disconnected:", reason);
});

whatsApp.initialize().catch((error) => {
  console.error("WhatsApp initialization failed. Retrying in one minute:", error);
  setTimeout(() => restart(error), 60000);
});

app.get("/", async (req, res) => {
  res.json({ ready: await isReady() });
});

app.get("/send-cozy-monday-poll", async (req, res) => {
  try {
    if (!(await isReady())) {
      return res
        .status(503)
        .json({ error: "WhatsApp is not connected and synchronized yet." });
    }

    const message = await whatsApp.sendMessage(
      COZY_POLL_CHAT_ID,
      new Poll(`🔴⚫ Cozy Monday (vanaf 18u)`, [
        "Ik zal er voor 19u zijn",
        "Ik zal er ten laatste om 20u zijn",
      ]),
      { waitUntilMsgSent: true }
    );

    console.log("Cozy Monday poll sent");

    // https://www.calculator.net/time-duration-calculator.html?today=12%2F06%2F2025&starthour2=10&startmin2=00&startsec2=0&startunit2=a&ageat=12%2F07%2F2025&endhour2=10&endmin2=00&endsec2=0&endunit2=p&ctype=2&x=Calculate#twodates
    const pinDurationInSeconds = 129600;
    const pinned = await pinPoll(message, pinDurationInSeconds);
    if (!pinned) {
      throw new Error(`Cozy Monday poll ${message.id.id} was sent, but WhatsApp did not pin it`);
    }

    console.log("Cozy Monday poll pinned");

    res.json({
      status: "sent",
      id: message.id.id,
      timestamp: message.timestamp,
    });
  } catch (err) {
    console.error("Sending Cozy Monday poll failed:", err);
    res.status(500).json({ error: "Failed to send Cozy Monday poll message", details: String(err.message || err) });
  }
});

app.get("/send-cozy-zunday-poll", async (req, res) => {
  try {
    if (!(await isReady())) {
      return res
        .status(503)
        .json({ error: "WhatsApp is not connected and synchronized yet." });
    }

    const message = await whatsApp.sendMessage(
      COZY_POLL_CHAT_ID,
      new Poll(`🔴⚫ Cozy Zunday (vanaf 17u)`, [
        "Ik zal er voor 18u zijn",
        "Ik zal er ten laatste om 19u zijn",
      ]),
      { waitUntilMsgSent: true }
    );

    console.log("Cozy Zunday poll sent");

    // https://www.calculator.net/time-duration-calculator.html?today=12%2F06%2F2025&starthour2=10&startmin2=00&startsec2=0&startunit2=a&ageat=12%2F07%2F2025&endhour2=10&endmin2=00&endsec2=0&endunit2=p&ctype=2&x=Calculate#twodates
    const pinDurationInSeconds = 129600;
    const pinned = await pinPoll(message, pinDurationInSeconds);
    if (!pinned) {
      throw new Error(`Cozy Zunday poll ${message.id.id} was sent, but WhatsApp did not pin it`);
    }

    console.log("Cozy Zunday poll pinned");

    res.json({
      status: "sent",
      id: message.id.id,
      timestamp: message.timestamp,
    });
  } catch (err) {
    console.error("Sending Cozy Zunday poll failed:", err);
    res.status(500).json({ error: "Failed to send Cozy Zunday poll message", details: String(err.message || err) });
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Listening on: http://localhost:${PORT}`);
});
