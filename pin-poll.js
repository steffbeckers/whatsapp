// Runs inside WhatsApp Web. New builds take an options object instead of
// the three positional arguments used by whatsapp-web.js 1.34.8.
async function pinInBrowser(messageId, seconds) {
  const { sendPinInChatMsg } = window.require("WAWebSendPinMessageAction");
  if (sendPinInChatMsg.length !== 1) {
    return window.WWebJS.pinUnpinMsgAction(messageId, 1, seconds);
  }

  const { Msg } = window.require("WAWebCollections");
  const msg = Msg.get(messageId) || (await Msg.getMessagesById([messageId]))?.messages?.[0];
  if (!msg) return false;

  // WhatsApp's preset durations don't include 36 hours. Restrict the custom
  // duration to this request and restore the original even on failure.
  const constants = window.require("WAWebPinMsgConstants");
  const original = constants.getPinExpiryDuration;
  const option = {};
  constants.getPinExpiryDuration = (value) => value === option ? seconds : original(value);
  try {
    const result = await sendPinInChatMsg({ msg, pinType: 1, pinExpiryDurationOption: option });
    return result?.messageSendResult === "OK";
  } finally {
    constants.getPinExpiryDuration = original;
  }
}

// Serialize pins so that concurrent requests cannot restore each other's
// temporary expiry function out of order.
let pending = Promise.resolve();
module.exports = function pinPoll(message, seconds) {
  const result = pending.then(() =>
    message.client.pupPage.evaluate(pinInBrowser, message.id._serialized, seconds)
  );
  pending = result.catch(() => {});
  return result;
};
